use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tauri::ipc::Channel;
use tokio::sync::oneshot;

#[derive(Debug, Deserialize, Serialize)]
pub struct ChatMessagePayload {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
pub enum StreamEvent {
    Delta(String),
    Model(String),
    Done,
    Error(String),
}

pub struct StreamManager {
    pub client: reqwest::Client,
    pub cancellations: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

/// Cleans user/imported API keys to match CC Switch & Claude Code behavior:
/// trims whitespace, strips accidental wrapping quotes, and strips leading "Bearer ".
fn clean_api_key(raw: &str) -> String {
    let mut s = raw.trim();
    if (s.starts_with('"') && s.ends_with('"') && s.len() >= 2)
        || (s.starts_with('\'') && s.ends_with('\'') && s.len() >= 2)
    {
        s = s[1..s.len() - 1].trim();
    }
    if s.len() >= 7 && s[..7].eq_ignore_ascii_case("bearer ") {
        s = s[7..].trim();
    }
    s.to_string()
}

impl StreamManager {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            client,
            cancellations: Mutex::new(HashMap::new()),
        }
    }

    pub fn abort(&self, request_id: &str) {
        if let Ok(mut map) = self.cancellations.lock() {
            if let Some(tx) = map.remove(request_id) {
                let _ = tx.send(());
            }
        }
    }

    pub async fn stream_chat(
        &self,
        request_id: String,
        protocol: String,
        endpoint: String,
        api_key: String,
        model: String,
        temperature: f32,
        messages: Vec<ChatMessagePayload>,
        on_event: Channel<StreamEvent>,
    ) -> Result<(), String> {
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        {
            let mut map = self.cancellations.lock().map_err(|e| e.to_string())?;
            map.insert(request_id.clone(), cancel_tx);
        }

        let is_anthropic = protocol == "anthropic";
        let key_clean = clean_api_key(&api_key);
        // Align with CC Switch / Claude Code / One API / New API relays:
        // Official Anthropic keys (sk-ant-*) default to x-api-key; relay tokens (ANTHROPIC_AUTH_TOKEN)
        // default to Authorization: Bearer, with automatic 401/403 header fallback.
        let mut use_bearer_for_anthropic = !key_clean.starts_with("sk-ant-");
        let mut tried_alt_auth = false;

        let model_lower = model.to_lowercase();
        let omit_temp_initially = model_lower.starts_with("o1")
            || model_lower.starts_with("o3")
            || model_lower.starts_with("o4")
            || model_lower.starts_with("gpt-5")
            || model_lower.contains("kimi-k2.5")
            || model_lower.contains("deepseek-reasoner");

        let build_body = |include_temp: bool| -> serde_json::Value {
            if is_anthropic {
                let system_text: String = messages
                    .iter()
                    .filter(|m| m.role == "system")
                    .map(|m| m.content.as_str())
                    .collect::<Vec<_>>()
                    .join("\n\n");
                let non_system: Vec<&ChatMessagePayload> =
                    messages.iter().filter(|m| m.role != "system").collect();

                let mut obj = serde_json::json!({
                    "model": model,
                    "max_tokens": 4096,
                    "stream": true,
                    "messages": non_system
                });
                if include_temp {
                    obj["temperature"] = serde_json::json!(temperature);
                }
                if !system_text.is_empty() {
                    obj["system"] = serde_json::json!(system_text);
                }
                obj
            } else {
                let mut obj = serde_json::json!({
                    "model": model,
                    "messages": messages,
                    "stream": true
                });
                if include_temp {
                    obj["temperature"] = serde_json::json!(temperature);
                }
                obj
            }
        };

        let build_req = |body: &serde_json::Value, use_bearer: bool| {
            let mut req = self
                .client
                .post(&endpoint)
                .header("Content-Type", "application/json");
            if is_anthropic {
                if !key_clean.is_empty() {
                    if use_bearer {
                        req = req.header("Authorization", format!("Bearer {}", key_clean));
                    } else {
                        req = req.header("x-api-key", &key_clean);
                    }
                }
                req = req.header("anthropic-version", "2023-06-01");
            } else if !key_clean.is_empty() {
                req = req.header("Authorization", format!("Bearer {}", key_clean));
            }
            req.json(body)
        };

        let mut include_temp = !omit_temp_initially;
        let res = loop {
            let body = build_body(include_temp);
            let send_fut = build_req(&body, use_bearer_for_anthropic).send();
            let resp = tokio::select! {
                _ = &mut cancel_rx => {
                    self.cleanup(&request_id);
                    return Err("已取消请求".into());
                }
                result = send_fut => {
                    match result {
                        Ok(r) => r,
                        Err(e) => {
                            self.cleanup(&request_id);
                            return Err(format!("网络请求失败: {}", e));
                        }
                    }
                }
            };

            if resp.status().is_success() {
                break resp;
            }

            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            if is_anthropic
                && !tried_alt_auth
                && !key_clean.is_empty()
                && (status.as_u16() == 401 || status.as_u16() == 403)
            {
                // Auto-retry once with alternate Anthropic auth header (Bearer <-> x-api-key)
                tried_alt_auth = true;
                use_bearer_for_anthropic = !use_bearer_for_anthropic;
                continue;
            }
            if include_temp
                && status.as_u16() == 400
                && err_body.to_lowercase().contains("temperature")
            {
                // Auto-retry once without temperature for models that enforce default temperature
                include_temp = false;
                continue;
            }

            self.cleanup(&request_id);
            return Err(format!("API 错误 ({}): {}", status, err_body));
        };

        let mut stream = res.bytes_stream();
        // Buffer raw bytes until '\n' so multi-byte UTF-8 CJK characters split across TCP chunks never corrupt
        let mut byte_buffer: Vec<u8> = Vec::new();
        let mut reported_model = false;

        loop {
            tokio::select! {
                _ = &mut cancel_rx => {
                    self.cleanup(&request_id);
                    return Err("已取消请求".into());
                }
                chunk = stream.next() => {
                    match chunk {
                        Some(Ok(bytes)) => {
                            byte_buffer.extend_from_slice(&bytes);
                            while let Some(pos) = byte_buffer.iter().position(|&b| b == b'\n') {
                                let line_bytes: Vec<u8> = byte_buffer.drain(..=pos).collect();
                                let line = String::from_utf8_lossy(&line_bytes).trim().to_string();
                                if !line.starts_with("data:") {
                                    continue;
                                }
                                let data = line[5..].trim();
                                if data.is_empty() || data == "[DONE]" {
                                    continue;
                                }
                                if let Ok(val) = serde_json::from_str::<serde_json::Value>(data) {
                                    if !reported_model {
                                        let actual_model = if is_anthropic {
                                            val["message"]["model"].as_str()
                                        } else {
                                            val["model"].as_str()
                                        };
                                        if let Some(m) = actual_model {
                                            if !m.is_empty() {
                                                reported_model = true;
                                                let _ = on_event.send(StreamEvent::Model(m.to_string()));
                                            }
                                        }
                                    }
                                    let delta_opt = if is_anthropic {
                                        if val["type"].as_str() == Some("content_block_delta") {
                                            val["delta"]["text"].as_str()
                                        } else {
                                            None
                                        }
                                    } else {
                                        val["choices"][0]["delta"]["content"].as_str()
                                    };
                                    if let Some(delta) = delta_opt {
                                        if !delta.is_empty() {
                                            let _ = on_event.send(StreamEvent::Delta(delta.to_string()));
                                        }
                                    }
                                }
                            }
                        }
                        Some(Err(e)) => {
                            self.cleanup(&request_id);
                            let _ = on_event.send(StreamEvent::Error(e.to_string()));
                            return Err(e.to_string());
                        }
                        None => break,
                    }
                }
            }
        }

        self.cleanup(&request_id);
        let _ = on_event.send(StreamEvent::Done);
        Ok(())
    }

    pub async fn fetch_models(
        &self,
        protocol: String,
        endpoint: String,
        api_key: String,
    ) -> Result<Vec<String>, String> {
        let is_anthropic = protocol == "anthropic";
        let key_clean = clean_api_key(&api_key);
        let mut use_bearer_for_anthropic = !key_clean.starts_with("sk-ant-");
        let mut tried_alt_auth = false;

        let res = loop {
            let mut req = self.client.get(&endpoint).timeout(Duration::from_secs(20));
            if is_anthropic {
                if !key_clean.is_empty() {
                    if use_bearer_for_anthropic {
                        req = req.header("Authorization", format!("Bearer {}", key_clean));
                    } else {
                        req = req.header("x-api-key", &key_clean);
                    }
                }
                req = req.header("anthropic-version", "2023-06-01");
            } else if !key_clean.is_empty() {
                req = req.header("Authorization", format!("Bearer {}", key_clean));
            }

            let resp = req
                .send()
                .await
                .map_err(|e| format!("拉取模型列表失败: {}", e))?;
            if resp.status().is_success() {
                break resp;
            }

            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            if is_anthropic
                && !tried_alt_auth
                && !key_clean.is_empty()
                && (status.as_u16() == 401 || status.as_u16() == 403)
            {
                tried_alt_auth = true;
                use_bearer_for_anthropic = !use_bearer_for_anthropic;
                continue;
            }
            return Err(format!("接口返回错误 ({}): {}", status, err_body));
        };

        let json: serde_json::Value = res
            .json()
            .await
            .map_err(|e| format!("解析模型列表 JSON 失败: {}", e))?;

        let mut ids: Vec<String> = Vec::new();
        if let Some(arr) = json.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                    if !id.is_empty() {
                        ids.push(id.to_string());
                    }
                }
            }
        } else if let Some(arr) = json.get("models").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(id) = item
                    .get("id")
                    .or_else(|| item.get("name"))
                    .and_then(|v| v.as_str())
                {
                    if !id.is_empty() {
                        ids.push(id.to_string());
                    }
                }
            }
        }

        ids.sort();
        ids.dedup();
        Ok(ids)
    }

    fn cleanup(&self, request_id: &str) {
        if let Ok(mut map) = self.cancellations.lock() {
            map.remove(request_id);
        }
    }
}
