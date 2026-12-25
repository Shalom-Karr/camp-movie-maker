//! The transitions, as ffmpeg makes them. ui/blends.js draws the same ones, with the same numbers, for the preview.
pub const BLENDS: [&str; 59] = [
    "fold", "flip", "clock", "pinwheel", "slideleft", "mosaic", "squares", "scatter", "blur", "spin",
    "staropen", "starclose", "shades", "shadesv", "blinds", "blindsv", "curtain", "heartopen", "heartclose", "bubbles",
    "fade", "fadeblack", "fadewhite", "zoomin", "shrink", "grow", "flipv", "squeezeh", "squeezev",
    "slideright", "slideup", "slidedown", "coverleft", "coverright", "coverup", "coverdown", "revealleft", "revealright", "revealup", "revealdown",
    "wipeleft", "wiperight", "wipeup", "wipedown", "smoothleft", "smoothright", "slices", "corner", "arrow",
    "circleopen", "circleclose", "diamondopen", "diamondclose", "dooropen", "doorclose", "splitopen", "checker", "comb", "combv",
];

/// The filters that turn [a] and [b] into one picture stream over this many seconds. None for names that are not a blend.
pub fn blend(name: &str, secs: f64) -> Option<String> {
    if !BLENDS.contains(&name) { return None; }
    // x and y go from 0 to 1, dx and dy are the distance from the middle in screen widths, q is how far it is, P is what is left
    const DX: &str = "((X-W/2)/W)"; const DY: &str = "((Y-H/2)/W)"; const Q: &str = "(1-P)";
    let angle = format!("mod(atan2({DX},-{DY})+2*PI,2*PI)");
    let plane = |y: &str, u: &str, v: &str| format!("if(eq(PLANE,0),{y},if(eq(PLANE,1),{u},{v}))");
    let at = |k: char, x: &str, y: &str| plane(&format!("{k}0({x},{y})"), &format!("{k}1({x},{y})"), &format!("{k}2({x},{y})"));
    let black = plane("16", "128", "128");
    let long = format!("duration={secs}:offset=0");
    // Working out a shape for every point of a big picture is slow, so it is done small, and made big as a mask. White is where the top one shows.
    let mask = |expr: String| format!("color=black:s=640x360:r=25:d={secs},format=gray,split[k1][k2];[k1][k2]xfade=transition=custom:expr='{expr}':{long},scale=1920:1080[m]");
    let shape = |inside: String, yes: u8, no: u8| Some(format!("{};[b][m]alphamerge[bm];[a][bm]overlay=format=yuv420", mask(format!("if({inside},{yes},{no})"))));
    let show = |inside: String| shape(inside, 255, 0); // the new clip shows inside a growing shape
    let leave = |inside: String| shape(inside, 0, 255); // the old clip shows inside a shrinking one
    let two = |a: String, b: String| format!("if(gt(P,0.5),{a},{b})");
    // no st() or ld() in here: ffmpeg works on several rows at once and they would share them
    let star = |r: String| format!("gte(lt({DX}*0.00000-{DY}*1.00000,{r}*0.30902)+lt({DX}*0.95106-{DY}*0.30902,{r}*0.30902)+lt({DX}*0.58779-{DY}*-0.80902,{r}*0.30902)+lt({DX}*-0.58779-{DY}*-0.80902,{r}*0.30902)+lt({DX}*-0.95106-{DY}*0.30902,{r}*0.30902),4)*gt({r},0)"); // a star is where at least 4 of its 5 lines agree
    let heart = |r: String| format!("if(lt(abs({DX})+abs({DY}),{r}),1,lt(hypot(abs({DX})-{r}/2,{DY}+{r}/2),0.70711*{r}))"); // a tilted square and two circles
    let circle = |r: String| format!("lt(hypot({DX},{DY}),{r})");
    let through = |c: String| two(format!("A*(2*P-1)+{c}*(2-2*P)"), format!("B*(1-2*P)+{c}*2*P"));
    let diamond = |r: String| format!("lt(abs({DX})+abs({DY}),{r})");
    let luck = "mod(abs(sin(floor(X/W*16)*12.9898+floor(Y/H*9)*78.233))*43758.5453,1)";
    let cover = |line: &str, color: &str| Some(format!("{};color={color}:s=1920x1080:r=25:d={secs},format=yuv420p[c];[c][m]alphamerge[cm];[a][b]xfade=transition=custom:expr='if(gt(P,0.5),A,B)':{long}[ab];[ab][cm]overlay=format=yuv420",
        mask(two(format!("if({},0,255)", line.replace('q', "(2-2*P)")), format!("if({},0,255)", line.replace('q', "(2*P)"))))));
    let turn = |k: char, z: &str| { // a clip shrunk to z and turned
        let (x, y) = (format!("({DX}*cos(2*PI*P)-{DY}*sin(2*PI*P))"), format!("({DX}*sin(2*PI*P)+{DY}*cos(2*PI*P))"));
        format!("if(lt(abs({x}),{z}/2)*lt(abs({y}),{z}/2*H/W),{},{black})", at(k, &format!("{x}/{z}*W+W/2"), &format!("{y}/{z}*W+H/2")))
    };
    let flip = |k: char, z: &str, tall: bool| { let (v, m) = if tall { ("Y", "H") } else { ("X", "W") }; let p = format!("(({v}/{m}-0.5)/max({z},0.001)+0.5)*{m}"); format!("if(lt(abs({v}/{m}-0.5),{z}/2),{},{black})", if tall { at(k, "X", &p) } else { at(k, &p, "Y") }) };
    let small = |k: char, other: char, z: &str| format!("if(lt(max(abs(X/W-0.5),abs(Y/H-0.5)),{z}/2),{},{other})", at(k, &format!("((X/W-0.5)/max({z},0.001)+0.5)*W"), &format!("((Y/H-0.5)/max({z},0.001)+0.5)*H")));
    let expr = match name {
        "fold" => format!("if(lt(X/W,{Q}),{},{})", at('b', "X/max(1-P,0.001)", "Y"), at('a', "(X-(1-P)*W)/max(P,0.001)", "Y")),
        "flip" => two(flip('a', "(2*P-1)", false), flip('b', "(1-2*P)", false)), "flipv" => two(flip('a', "(2*P-1)", true), flip('b', "(1-2*P)", true)),
        "clock" => return show(format!("lt({angle},2*PI*{Q})")), "pinwheel" => return show(format!("lt(mod({angle},PI/4),PI/4*{Q})")),
        "mosaic" => return show(format!("lt({luck},{Q})")), "scatter" => return show(format!("lt(0.5*{luck}+0.5*hypot(floor(X/W*16)-7.5,floor(Y/H*9)-4)/8.51,{Q})")),
        "squares" => return show(format!("lt(2*max(abs(mod(X/W*16,1)-0.5),abs(mod(Y/H*9,1)-0.5)),2*{Q}-(floor(X/W*16)+floor(Y/H*9))/23)")),
        "checker" => return show(format!("lt(mod(X/W*8,1),2*{Q}-mod(floor(X/W*8)+floor(Y/H*4.5),2))")),
        "bubbles" => return show(format!("lt(hypot(mod(X/W*8,1)-0.5,mod(Y/H*4.5,1)-0.5),0.72*{Q})")),
        "spin" => return Some(format!("[a]scale=960:540[as];[b]scale=960:540[bs];[as][bs]xfade=transition=custom:expr='{}':{long},scale=1920:1080", two(turn('a', "(2*P-1)"), turn('b', "(1-2*P)")))), // four times faster, and nobody sees it while it spins
        "shrink" => small('a', 'B', "P"), "grow" => small('b', 'A', Q),
        "staropen" => return show(star(format!("1.52*{Q}"))), "starclose" => return leave(star("1.52*P".into())),
        "heartopen" => return show(heart(format!("0.8*{Q}"))), "heartclose" => return leave(heart("0.8*P".into())),
        "diamondopen" => return show(diamond(format!("0.79*{Q}"))), "diamondclose" => return leave(diamond("0.79*P".into())),
        "shades" => return cover("gte(mod(Y/H*8,1),q)", "0xd8d2c4"), "shadesv" => return cover("gte(mod(X/W*12,1),q)", "0xd8d2c4"),
        "curtain" => return cover("lt(abs(X/W-0.5),0.5-q/2)", "0x8c1c2b"),
        "blinds" => return show(format!("lt(mod(Y/H*8,1),{Q})")), "blindsv" => return show(format!("lt(mod(X/W*12,1),{Q})")),
        "corner" => return show(format!("lt(X/W+Y/H,2*{Q})")), "arrow" => return show(format!("lt(X/W+abs(Y/H-0.5)*0.6,1.3*{Q})")),
        "dooropen" => return show(format!("lt(abs(X/W-0.5),{Q}/2)")), "doorclose" => return leave("lt(abs(X/W-0.5),P/2)".into()), "splitopen" => return show(format!("lt(abs(Y/H-0.5),{Q}/2)")),
        "slices" => return show(format!("lt(mod(X/W*12,1),2*{Q}-floor(X/W*12)/11)")),
        "comb" => return show(format!("if(mod(floor(Y/H*8),2),gt(X/W,P),lt(X/W,{Q}))")), "combv" => return show(format!("if(mod(floor(X/W*12),2),gt(Y/H,P),lt(Y/H,{Q}))")),
        "fadeblack" => through(black.clone()), "fadewhite" => through(plane("235", "128", "128")), "circleopen" => return show(circle(format!("0.58*{Q}"))), "circleclose" => return leave(circle("0.58*P".into())),
        "blur" => return Some(format!("[a][b]xfade=transition=hblur:{long}")),
        _ => return Some(format!("[a][b]xfade=transition={name}:{long}")),
    };
    Some(format!("[a][b]xfade=transition=custom:expr='{expr}':{long}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_window_has_the_same_list() {
        let js = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../ui/blends.js")).unwrap();
        let list = js.split("const JOINS = ").nth(1).unwrap().split("];").next().unwrap();
        let ids: Vec<&str> = list.split("['").skip(1).map(|x| x.split('\'').next().unwrap()).collect();
        assert_eq!(ids[..2], ["", "cut"]); assert_eq!(ids[2..], BLENDS);
        assert_eq!(blend("x", 1.0), None);
    }
}
