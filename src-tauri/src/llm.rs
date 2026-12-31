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

        let mut req = self
            .client
            .post(&endpoint)
            .header("Content-Type", "application/json");

        let body = if is_anthropic {
            if !api_key.trim().is_empty() {
                req = req.header("x-api-key", api_key.trim());
            }
            req = req.header("anthropic-version", "2023-06-01");

            let system_text: String = messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            let non_system: Vec<&ChatMessagePayload> =
                messages.iter().filter(|m| m.role != "system").collect();

            if system_text.is_empty() {
                serde_json::json!({
                    "model": model,
                    "max_tokens": 4096,
                    "temperature": temperature,
                    "stream": true,
                    "messages": non_system
                })
            } else {
                serde_json::json!({
                    "model": model,
                    "max_tokens": 4096,
                    "temperature": temperature,
                    "stream": true,
                    "system": system_text,
                    "messages": non_system
                })
            }
        } else {
            if !api_key.trim().is_empty() {
                req = req.header("Authorization", format!("Bearer {}", api_key.trim()));
            }
            serde_json::json!({
                "model": model,
                "messages": messages,
                "temperature": temperature,
                "stream": true
            })
        };

        let send_fut = req.json(&body).send();
        let res = tokio::select! {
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

        if !res.status().is_success() {
            let status = res.status();
            let err_body = res.text().await.unwrap_or_default();
            self.cleanup(&request_id);
            return Err(format!("API 错误 ({}): {}", status, err_body));
        }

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
        let mut req = self.client.get(&endpoint).timeout(Duration::from_secs(20));
        if protocol == "anthropic" {
            if !api_key.trim().is_empty() {
                req = req.header("x-api-key", api_key.trim());
            }
            req = req.header("anthropic-version", "2023-06-01");
        } else if !api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", api_key.trim()));
        }

        let res = req
            .send()
            .await
            .map_err(|e| format!("拉取模型列表失败: {}", e))?;
        if !res.status().is_success() {
            let status = res.status();
            let err_body = res.text().await.unwrap_or_default();
            return Err(format!("接口返回错误 ({}): {}", status, err_body));
        }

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
