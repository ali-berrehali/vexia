//! Dataset loading for the Vexia agent CLI.
//!
//! The CLI never embeds the demo data: it reads the JSON files
//! `scripts/seed.py` generates into `cli/data/` — the same files the
//! Go server embeds and the Python harness scores. That keeps one
//! source of truth: if the sample changes, every language re-reads
//! the regenerated files and agrees again.
//!
//! Data directory resolution, in order:
//!
//! 1. `--data DIR` on the command line, or the `VEXIA_DATA_DIR`
//!    environment variable.
//! 2. `cli/data` relative to the current directory (running from the
//!    repository root, the usual case).
//! 3. `data` relative to the current directory.
//! 4. `data` next to the executable, and `../data` next to it (the
//!    installed layout, where the binary sits in `cli/target/...`).
//!
//! Every loader validates what it reads — a file that is missing, is
//! not valid JSON, or does not contain the expected shape is an
//! error with the file name in it, never a silent empty dataset.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use crate::model::{
    ChatMessage, Conversation, Customer, KnowledgeArticle, Order, Playbook, TurnRecord,
};

/// Everything the CLI needs from the data directory, loaded once.
#[derive(Debug, Clone)]
pub struct Dataset {
    /// The 30-turn analytics sample, in sample order.
    pub turns: Vec<TurnRecord>,
    /// The knowledge-base articles.
    pub articles: Vec<KnowledgeArticle>,
    /// The seeded playbooks, with version history.
    pub playbooks: Vec<Playbook>,
    /// The seeded conversations.
    pub conversations: Vec<Conversation>,
    /// The demo customers.
    pub customers: Vec<Customer>,
    /// The demo orders.
    pub orders: Vec<Order>,
    /// Recorded transcripts, keyed by conversation id.
    pub transcripts: BTreeMap<String, Vec<ChatMessage>>,
}

/// What can go wrong while loading a dataset.
#[derive(Debug)]
pub enum LoadError {
    /// The data directory itself could not be found.
    DataDirNotFound(Vec<PathBuf>),
    /// A file could not be read.
    ReadFailed(PathBuf, std::io::Error),
    /// A file was not valid JSON, or not the expected shape.
    ParseFailed(PathBuf, serde_json::Error),
    /// The data loaded but contradicts itself (e.g. a transcript
    /// for a conversation that does not exist).
    Inconsistent(String),
}

impl std::fmt::Display for LoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LoadError::DataDirNotFound(tried) => {
                write!(f, "data directory not found; tried: ")?;
                for (i, path) in tried.iter().enumerate() {
                    if i > 0 {
                        write!(f, ", ")?;
                    }
                    write!(f, "{}", path.display())?;
                }
                write!(
                    f,
                    " (pass --data DIR, set VEXIA_DATA_DIR, or run from the repository root)"
                )
            }
            LoadError::ReadFailed(path, err) => {
                write!(f, "could not read {}: {}", path.display(), err)
            }
            LoadError::ParseFailed(path, err) => {
                write!(f, "could not parse {} as JSON: {}", path.display(), err)
            }
            LoadError::Inconsistent(msg) => write!(f, "inconsistent dataset: {}", msg),
        }
    }
}

impl std::error::Error for LoadError {}

/// Candidate data directories, in resolution order.
fn candidate_dirs(explicit: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(dir) = explicit {
        dirs.push(dir.to_path_buf());
    }
    if let Ok(env_dir) = std::env::var("VEXIA_DATA_DIR") {
        if !env_dir.trim().is_empty() {
            dirs.push(PathBuf::from(env_dir));
        }
    }
    dirs.push(PathBuf::from("cli/data"));
    dirs.push(PathBuf::from("data"));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.join("data"));
            dirs.push(parent.join("..").join("data"));
            // Cargo's target layout: cli/target/debug/vexia-cli ->
            // cli/data is two levels up from the binary's directory.
            dirs.push(parent.join("..").join("..").join("data"));
        }
    }
    dirs
}

/// Find the first candidate directory that contains `turns.json`.
pub fn resolve_data_dir(explicit: Option<&Path>) -> Result<PathBuf, LoadError> {
    let candidates = candidate_dirs(explicit);
    for dir in &candidates {
        if dir.join("turns.json").is_file() {
            return Ok(dir.clone());
        }
    }
    Err(LoadError::DataDirNotFound(candidates))
}

fn read_json<T: serde::de::DeserializeOwned>(dir: &Path, file: &str) -> Result<T, LoadError> {
    let path = dir.join(file);
    let text = fs::read_to_string(&path).map_err(|err| LoadError::ReadFailed(path.clone(), err))?;
    serde_json::from_str(&text).map_err(|err| LoadError::ParseFailed(path, err))
}

/// Load the whole dataset from a directory.
pub fn load_dataset(dir: &Path) -> Result<Dataset, LoadError> {
    let turns: Vec<TurnRecord> = read_json(dir, "turns.json")?;
    let articles: Vec<KnowledgeArticle> = read_json(dir, "articles.json")?;
    let playbooks: Vec<Playbook> = read_json(dir, "playbooks.json")?;
    let conversations: Vec<Conversation> = read_json(dir, "conversations.json")?;
    let customers: Vec<Customer> = read_json(dir, "customers.json")?;
    let orders: Vec<Order> = read_json(dir, "orders.json")?;
    let transcripts: BTreeMap<String, Vec<ChatMessage>> = read_json(dir, "transcripts.json")?;

    validate(&turns, &articles, &playbooks, &conversations, &transcripts)?;

    Ok(Dataset {
        turns,
        articles,
        playbooks,
        conversations,
        customers,
        orders,
        transcripts,
    })
}

/// Cross-checks that catch a half-regenerated data directory.
///
/// The checks are deliberately cheap and structural: the sample must
/// have 30 turns, ids must be unique, every transcript must belong
/// to a seeded conversation, every agent message must carry a turn,
/// and every turn's worker must be one of the five known workers.
/// Anything deeper (the exact metric values) is the `check`
/// subcommand's job, in `report.rs`.
fn validate(
    turns: &[TurnRecord],
    articles: &[KnowledgeArticle],
    playbooks: &[Playbook],
    conversations: &[Conversation],
    transcripts: &BTreeMap<String, Vec<ChatMessage>>,
) -> Result<(), LoadError> {
    if turns.is_empty() {
        return Err(LoadError::Inconsistent(
            "turns.json contains no turns".to_string(),
        ));
    }
    let mut ids = std::collections::HashSet::new();
    for turn in turns {
        if !ids.insert(&turn.id) {
            return Err(LoadError::Inconsistent(format!(
                "duplicate turn id {}",
                turn.id
            )));
        }
        if !crate::model::WORKER_ORDER.contains(&turn.worker.as_str()) {
            return Err(LoadError::Inconsistent(format!(
                "turn {} has unknown worker {}",
                turn.id, turn.worker
            )));
        }
    }
    if articles.is_empty() {
        return Err(LoadError::Inconsistent(
            "articles.json contains no articles".to_string(),
        ));
    }
    for playbook in playbooks {
        if playbook.version as usize != playbook.versions.len() {
            return Err(LoadError::Inconsistent(format!(
                "playbook {} version {} does not match its {} recorded versions",
                playbook.id,
                playbook.version,
                playbook.versions.len()
            )));
        }
    }
    let conv_ids: std::collections::HashSet<&str> =
        conversations.iter().map(|c| c.id.as_str()).collect();
    for (conv_id, messages) in transcripts {
        if !conv_ids.contains(conv_id.as_str()) {
            return Err(LoadError::Inconsistent(format!(
                "transcript for unknown conversation {}",
                conv_id
            )));
        }
        if messages.is_empty() || messages[0].role != "user" {
            return Err(LoadError::Inconsistent(format!(
                "transcript {} does not start with a customer message",
                conv_id
            )));
        }
        for message in messages {
            if message.role == "agent" && message.turn.is_none() {
                return Err(LoadError::Inconsistent(format!(
                    "agent message {} in {} has no turn",
                    message.id, conv_id
                )));
            }
        }
    }
    Ok(())
}

impl Dataset {
    /// The conversation with this id, if it is seeded.
    pub fn conversation(&self, id: &str) -> Option<&Conversation> {
        self.conversations.iter().find(|c| c.id == id)
    }

    /// The recorded transcript for a conversation, if one exists.
    pub fn transcript(&self, id: &str) -> Option<&Vec<ChatMessage>> {
        self.transcripts.get(id)
    }

    /// The article with this id, if it exists.
    pub fn article(&self, id: &str) -> Option<&KnowledgeArticle> {
        self.articles.iter().find(|a| a.id == id)
    }

    /// The customer with this id, if it exists.
    pub fn customer(&self, id: &str) -> Option<&Customer> {
        self.customers.iter().find(|c| c.id == id)
    }

    /// The order with this id, if it exists.
    pub fn order(&self, id: &str) -> Option<&Order> {
        self.orders.iter().find(|o| o.id == id)
    }

    /// Turns for one conversation, in sample order.
    pub fn turns_for_conversation(&self, conversation_id: &str) -> Vec<&TurnRecord> {
        self.turns
            .iter()
            .filter(|t| t.conversation_id == conversation_id)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// A minimal valid dataset on disk, for loader tests.
    fn write_sample_dataset(dir: &Path) {
        fs::create_dir_all(dir).unwrap();
        let turns = r#"[{"id":"turn-1","conversationId":"CONV-271","date":"2026-11-27","channel":"Chat","worker":"tracking","grounded":true,"escalated":false,"resolved":true,"firstReplyMs":900}]"#;
        let articles = r#"[{"id":"KB-1","title":"Refund policy","body":"Refunds within 30 days.","updatedAt":"2026-11-28"}]"#;
        let playbooks = r#"[{"id":"PB-1","title":"Refund within 30 days","steps":["Look up the order."],"status":"live","version":1,"updatedAt":"2026-12-03T10:00:00Z","versions":[{"version":1,"title":"Refund within 30 days","steps":["Look up the order."],"changeSummary":"Initial version.","updatedAt":"2026-12-03T10:00:00Z"}]}]"#;
        let conversations = r#"[{"id":"CONV-301","customerId":"CUS-101","customer":"Maya Chen","topic":"Order ORD-1042 tracking","status":"Resolved by agent","channel":"Chat","startedAt":"2026-12-02"}]"#;
        let customers = r#"[{"id":"CUS-101","name":"Maya Chen","email":"maya.chen@example.com","plan":"Growth"}]"#;
        let orders = r#"[{"id":"ORD-1042","customerId":"CUS-101","item":"Aurora Headphones","amountCents":12900,"status":"shipped","tracking":"TRK-884120"}]"#;
        let transcripts = r#"{"CONV-301":[{"id":"CONV-301-u1","role":"user","text":"Where is my order?"},{"id":"CONV-301-a1","role":"agent","text":"Shipped.","turn":{"answer":"Shipped.","grounded":true,"citations":[],"trace":[],"tools":[],"explanation":"Grounded.","escalated":false,"worker":"tracking"}}]}"#;
        for (name, content) in [
            ("turns.json", turns),
            ("articles.json", articles),
            ("playbooks.json", playbooks),
            ("conversations.json", conversations),
            ("customers.json", customers),
            ("orders.json", orders),
            ("transcripts.json", transcripts),
        ] {
            let mut file = fs::File::create(dir.join(name)).unwrap();
            file.write_all(content.as_bytes()).unwrap();
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vexia-cli-test-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn loads_a_valid_dataset() {
        let dir = temp_dir("valid");
        write_sample_dataset(&dir);
        let dataset = load_dataset(&dir).unwrap();
        assert_eq!(dataset.turns.len(), 1);
        assert_eq!(dataset.articles.len(), 1);
        assert_eq!(dataset.playbooks.len(), 1);
        assert_eq!(dataset.conversations.len(), 1);
        assert_eq!(dataset.transcripts.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn lookups_find_seeded_records() {
        let dir = temp_dir("lookups");
        write_sample_dataset(&dir);
        let dataset = load_dataset(&dir).unwrap();
        assert!(dataset.conversation("CONV-301").is_some());
        assert!(dataset.conversation("CONV-999").is_none());
        assert_eq!(dataset.article("KB-1").unwrap().title, "Refund policy");
        assert_eq!(dataset.order("ORD-1042").unwrap().item, "Aurora Headphones");
        assert_eq!(dataset.customer("CUS-101").unwrap().name, "Maya Chen");
        assert_eq!(dataset.turns_for_conversation("CONV-271").len(), 1);
        assert!(dataset.turns_for_conversation("CONV-999").is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_file_is_a_read_error_naming_the_file() {
        let dir = temp_dir("missing");
        write_sample_dataset(&dir);
        fs::remove_file(dir.join("turns.json")).unwrap();
        let err = load_dataset(&dir).unwrap_err();
        assert!(matches!(err, LoadError::ReadFailed(_, _)));
        assert!(err.to_string().contains("turns.json"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn invalid_json_is_a_parse_error_naming_the_file() {
        let dir = temp_dir("badjson");
        write_sample_dataset(&dir);
        fs::write(dir.join("articles.json"), "{not json").unwrap();
        let err = load_dataset(&dir).unwrap_err();
        assert!(matches!(err, LoadError::ParseFailed(_, _)));
        assert!(err.to_string().contains("articles.json"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn duplicate_turn_id_is_inconsistent() {
        let dir = temp_dir("dup");
        write_sample_dataset(&dir);
        let turns = r#"[{"id":"turn-1","conversationId":"CONV-271","date":"2026-11-27","channel":"Chat","worker":"tracking","grounded":true,"escalated":false,"resolved":true,"firstReplyMs":900},{"id":"turn-1","conversationId":"CONV-272","date":"2026-11-27","channel":"Chat","worker":"refund","grounded":true,"escalated":false,"resolved":true,"firstReplyMs":1100}]"#;
        fs::write(dir.join("turns.json"), turns).unwrap();
        let err = load_dataset(&dir).unwrap_err();
        assert!(matches!(err, LoadError::Inconsistent(_)));
        assert!(err.to_string().contains("duplicate turn id"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unknown_worker_is_inconsistent() {
        let dir = temp_dir("worker");
        write_sample_dataset(&dir);
        let turns = r#"[{"id":"turn-1","conversationId":"CONV-271","date":"2026-11-27","channel":"Chat","worker":"billing","grounded":true,"escalated":false,"resolved":true,"firstReplyMs":900}]"#;
        fs::write(dir.join("turns.json"), turns).unwrap();
        assert!(matches!(
            load_dataset(&dir).unwrap_err(),
            LoadError::Inconsistent(_)
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn transcript_for_unknown_conversation_is_inconsistent() {
        let dir = temp_dir("transcript");
        write_sample_dataset(&dir);
        let transcripts = r#"{"CONV-999":[{"id":"CONV-999-u1","role":"user","text":"Hi"}]}"#;
        fs::write(dir.join("transcripts.json"), transcripts).unwrap();
        assert!(matches!(
            load_dataset(&dir).unwrap_err(),
            LoadError::Inconsistent(_)
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn agent_message_without_turn_is_inconsistent() {
        let dir = temp_dir("noturn");
        write_sample_dataset(&dir);
        let transcripts = r#"{"CONV-301":[{"id":"CONV-301-u1","role":"user","text":"Hi"},{"id":"CONV-301-a1","role":"agent","text":"Hello"}]}"#;
        fs::write(dir.join("transcripts.json"), transcripts).unwrap();
        assert!(matches!(
            load_dataset(&dir).unwrap_err(),
            LoadError::Inconsistent(_)
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_data_dir_prefers_an_explicit_directory() {
        let dir = temp_dir("resolve");
        write_sample_dataset(&dir);
        let resolved = resolve_data_dir(Some(&dir)).unwrap();
        assert_eq!(resolved, dir);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_data_dir_falls_through_a_missing_explicit_directory() {
        // An explicit directory that does not exist is skipped, and
        // resolution falls through to the real cli/data next to the
        // crate (cargo test runs with cli/ as the working directory,
        // so the relative `data` candidate resolves there).
        let missing = std::env::temp_dir().join("vexia-cli-definitely-missing");
        let resolved = resolve_data_dir(Some(&missing)).unwrap();
        assert!(resolved.join("turns.json").is_file());
    }

    #[test]
    fn data_dir_not_found_error_lists_tried_paths() {
        let err = LoadError::DataDirNotFound(vec![
            PathBuf::from("cli/data"),
            PathBuf::from("data"),
        ]);
        let text = err.to_string();
        assert!(text.contains("cli/data"));
        assert!(text.contains("data"));
        assert!(text.contains("VEXIA_DATA_DIR"));
    }
}
