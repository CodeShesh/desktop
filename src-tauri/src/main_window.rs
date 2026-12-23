use std::time::Duration;

pub const READY_DEADLINE: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Show {
    Quietly,
    Focused,
}

#[derive(Debug)]
pub enum Gate {
    Closed(Option<Show>),
    Open,
}

impl Gate {
    pub fn for_start(background: bool) -> Self {
        if background {
            Gate::Closed(None)
        } else {
            Gate::Closed(Some(Show::Quietly))
        }
    }

    pub fn request(&mut self) -> Option<Show> {
        match self {
            Gate::Open => Some(Show::Focused),
            Gate::Closed(wanted) => {
                *wanted = Some(Show::Focused);
                None
            }
        }
    }

    pub fn open(&mut self) -> Option<Show> {
        match std::mem::replace(self, Gate::Open) {
            Gate::Open => None,
            Gate::Closed(wanted) => wanted,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_normal_start_shows_once_without_focus_when_the_gate_opens() {
        let mut gate = Gate::for_start(false);
        assert_eq!(gate.open(), Some(Show::Quietly));
        assert_eq!(gate.open(), None);
    }

    #[test]
    fn a_background_start_shows_nothing_when_the_gate_opens() {
        let mut gate = Gate::for_start(true);
        assert_eq!(gate.open(), None);
        assert_eq!(gate.open(), None);
    }

    #[test]
    fn a_request_before_the_gate_waits_and_is_served_with_focus() {
        for background in [false, true] {
            let mut gate = Gate::for_start(background);
            assert_eq!(gate.request(), None);
            assert_eq!(gate.request(), None);
            assert_eq!(gate.open(), Some(Show::Focused));
            assert_eq!(gate.open(), None);
        }
    }

    #[test]
    fn a_request_after_the_gate_shows_at_once_with_focus() {
        for background in [false, true] {
            let mut gate = Gate::for_start(background);
            gate.open();
            assert_eq!(gate.request(), Some(Show::Focused));
            assert_eq!(gate.request(), Some(Show::Focused));
        }
    }

    #[test]
    fn a_late_second_opening_does_not_show_a_window_the_user_closed() {
        let mut gate = Gate::for_start(false);
        assert_eq!(gate.open(), Some(Show::Quietly));
        assert_eq!(gate.request(), Some(Show::Focused));
        assert_eq!(gate.open(), None);
    }
}
