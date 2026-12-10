use near_sdk::serde_json::Value;

use crate::{SocialError, invalid_input};

pub fn validate_json_value_simple(value: &Value) -> Result<(), SocialError> {
    match value {
        Value::Object(obj) => {
            for key in obj.keys() {
                if key.is_empty() {
                    return Err(invalid_input!("Invalid JSON format"));
                }
            }
        }
        Value::Array(_) | Value::String(_) | Value::Number(_) | Value::Bool(_) | Value::Null => {}
    }
    Ok(())
}

/// Optional u64 field. Missing and JSON null are `None`. A JSON number or a
/// decimal string is accepted. `0` is preserved; callers decide whether it
/// means "no expiry".
pub fn parse_optional_u64_field(value: &Value, key: &str) -> Result<Option<u64>, SocialError> {
    let Some(raw) = value.get(key) else {
        return Ok(None);
    };
    if raw.is_null() {
        return Ok(None);
    }
    if let Some(n) = raw.as_u64() {
        return Ok(Some(n));
    }
    if let Some(s) = raw.as_str()
        && !s.is_empty()
        && !s.starts_with('+')
        && !s.starts_with('-')
        && let Ok(n) = s.parse::<u64>()
    {
        return Ok(Some(n));
    }
    Err(invalid_input!(format!(
        "{key} must be a non-negative integer"
    )))
}
