use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct CacheDb {
    conn: Mutex<Connection>,
}

#[derive(Debug, Serialize)]
pub struct CachedTranslationRow {
    pub block_id: String,
    pub page_number: i32,
    pub source_text: String,
    pub translated_text: String,
}

impl CacheDb {
    pub fn open(app_data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&app_data_dir).map_err(|e| e.to_string())?;
        let db_path = app_data_dir.join("moonrise_cache.sqlite");
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS translations (
                file_hash TEXT NOT NULL,
                block_id TEXT NOT NULL,
                page_number INTEGER NOT NULL,
                source_text TEXT NOT NULL,
                translated_text TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (file_hash, block_id)
            );
            CREATE TABLE IF NOT EXISTS summaries (
                file_hash TEXT PRIMARY KEY,
                content TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn get_translations(&self, file_hash: &str) -> Result<Vec<CachedTranslationRow>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT block_id, page_number, source_text, translated_text
                 FROM translations WHERE file_hash = ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![file_hash], |row| {
                Ok(CachedTranslationRow {
                    block_id: row.get(0)?,
                    page_number: row.get(1)?,
                    source_text: row.get(2)?,
                    translated_text: row.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn save_translation(
        &self,
        file_hash: &str,
        block_id: &str,
        page_number: i32,
        source_text: &str,
        translated_text: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;

        conn.execute(
            "INSERT INTO translations (file_hash, block_id, page_number, source_text, translated_text, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(file_hash, block_id) DO UPDATE SET
               page_number = excluded.page_number,
               source_text = excluded.source_text,
               translated_text = excluded.translated_text,
               updated_at = excluded.updated_at",
            params![file_hash, block_id, page_number, source_text, translated_text, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_summary(&self, file_hash: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT content FROM summaries WHERE file_hash = ?1")
            .map_err(|e| e.to_string())?;

        let mut rows = stmt.query(params![file_hash]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let content: String = row.get(0).map_err(|e| e.to_string())?;
            Ok(Some(content))
        } else {
            Ok(None)
        }
    }

    pub fn save_summary(&self, file_hash: &str, content: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;

        conn.execute(
            "INSERT INTO summaries (file_hash, content, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(file_hash) DO UPDATE SET
               content = excluded.content,
               updated_at = excluded.updated_at",
            params![file_hash, content, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }
}
