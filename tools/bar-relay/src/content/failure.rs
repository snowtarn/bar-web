// Why content work failed: the reason a client is told (a job's status, which any allowed page
// may read) and the detail only the logs keep. A failure of the bucket or of BAR's content hosts
// is told in general words: its detail may name a signed bucket address or the relay's own
// requests.

use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Failure {
    pub told: String,
    pub detail: String,
}

impl Failure {
    /// A reason clients may read as it is.
    pub fn told(reason: impl Into<String>) -> Self {
        let reason = reason.into();
        Self {
            told: reason.clone(),
            detail: reason,
        }
    }

    /// The relay's bucket failed.
    pub fn bucket(detail: impl Into<String>) -> Self {
        Self {
            told: "the relay's storage failed".into(),
            detail: detail.into(),
        }
    }

    /// BAR's content hosts failed or gave what cannot be used.
    pub fn source(detail: impl Into<String>) -> Self {
        Self {
            told: "the content hosts did not answer as expected".into(),
            detail: detail.into(),
        }
    }
}

impl fmt::Display for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.detail)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bucket_failure_tells_nothing_of_its_detail() {
        let failure = Failure::bucket("R2 put: https://r2.example/x?X-Amz-Signature=abc");
        assert!(!failure.told.contains("http"));
        assert!(failure.to_string().contains("X-Amz-Signature"));
    }

    #[test]
    fn a_told_reason_is_its_own_detail() {
        assert_eq!(Failure::told("over 5").detail, "over 5");
    }
}
