//! The transitions, as ffmpeg's xfade filter makes them. ui/blends.js shows the same ones.
pub const BLENDS: [&str; 9] = ["fade", "fadeblack", "fadewhite", "slideleft", "slideright", "wipeleft", "wiperight", "circleopen", "zoomin"];

/// The xfade options for a transition, without its length. None for names that are not a blend.
pub fn xfade(name: &str) -> Option<String> { BLENDS.contains(&name).then(|| format!("transition={name}")) }
