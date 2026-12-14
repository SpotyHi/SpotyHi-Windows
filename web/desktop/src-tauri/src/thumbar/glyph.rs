//! The Windows taskbar thumbnail-toolbar glyphs, ported from thumbar.ts. Each
//! glyph is a signed-distance field sampled per pixel into a premultiplied
//! BGRA bitmap (what `nativeImage.createFromBitmap` took): anti-aliased, and
//! toggles that are off are drawn at reduced opacity so the active shuffle /
//! repeat stand out.

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Glyph {
    ShuffleOff,
    ShuffleOn,
    Previous,
    Play,
    Pause,
    Next,
    RepeatOff,
    RepeatAll,
    RepeatOne,
}

pub const ICON_SIZE: usize = 32;

fn clamp01(value: f64) -> f64 {
    value.clamp(0.0, 1.0)
}

fn sd_circle(px: f64, py: f64, cx: f64, cy: f64, radius: f64) -> f64 {
    (px - cx).hypot(py - cy) - radius
}

fn sd_segment(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let pax = px - ax;
    let pay = py - ay;
    let bax = bx - ax;
    let bay = by - ay;
    let denom = bax * bax + bay * bay;
    let h = if denom > 0.0 {
        clamp01((pax * bax + pay * bay) / denom)
    } else {
        0.0
    };
    (pax - bax * h).hypot(pay - bay * h)
}

fn sd_rounded_box(
    px: f64,
    py: f64,
    cx: f64,
    cy: f64,
    half_w: f64,
    half_h: f64,
    radius: f64,
) -> f64 {
    let dx = (px - cx).abs() - (half_w - radius);
    let dy = (py - cy).abs() - (half_h - radius);
    dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - radius
}

#[allow(clippy::too_many_arguments)]
fn sd_triangle(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64, cx: f64, cy: f64) -> f64 {
    let e0x = bx - ax;
    let e0y = by - ay;
    let e1x = cx - bx;
    let e1y = cy - by;
    let e2x = ax - cx;
    let e2y = ay - cy;

    let v0x = px - ax;
    let v0y = py - ay;
    let v1x = px - bx;
    let v1y = py - by;
    let v2x = px - cx;
    let v2y = py - cy;

    let t0 = clamp01((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y));
    let t1 = clamp01((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y));
    let t2 = clamp01((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y));

    let pq0x = v0x - e0x * t0;
    let pq0y = v0y - e0y * t0;
    let pq1x = v1x - e1x * t1;
    let pq1y = v1y - e1y * t1;
    let pq2x = v2x - e2x * t2;
    let pq2y = v2y - e2y * t2;

    let d2 = (pq0x * pq0x + pq0y * pq0y)
        .min(pq1x * pq1x + pq1y * pq1y)
        .min(pq2x * pq2x + pq2y * pq2y);
    let s = (e0x * e2y - e0y * e2x).signum();
    let inside = (s * (v0x * e0y - v0y * e0x))
        .min(s * (v1x * e1y - v1y * e1x))
        .min(s * (v2x * e2y - v2y * e2x));
    -d2.sqrt() * inside.signum()
}

fn sd_shuffle_shape(px: f64, py: f64) -> f64 {
    let stroke = 1.05;
    let path_a = sd_segment(px, py, 8.5, 11.0, 12.2, 11.0)
        .min(sd_segment(px, py, 12.2, 11.0, 18.2, 19.2))
        .min(sd_segment(px, py, 18.2, 19.2, 21.8, 19.2))
        - stroke;
    let path_b = sd_segment(px, py, 8.5, 19.2, 12.2, 19.2)
        .min(sd_segment(px, py, 12.2, 19.2, 18.2, 11.0))
        .min(sd_segment(px, py, 18.2, 11.0, 21.8, 11.0))
        - stroke;
    let head_top = sd_triangle(px, py, 20.2, 8.4, 24.4, 11.0, 20.2, 13.6) - 0.35;
    let head_bottom = sd_triangle(px, py, 20.2, 16.6, 24.4, 19.2, 20.2, 21.8) - 0.35;
    path_a.min(path_b).min(head_top).min(head_bottom)
}

fn sd_repeat_loop(px: f64, py: f64) -> f64 {
    let stroke = 1.05;
    let top_arm = sd_segment(px, py, 8.8, 15.0, 8.8, 12.4)
        .min(sd_segment(px, py, 8.8, 12.4, 10.6, 10.6))
        .min(sd_segment(px, py, 10.6, 10.6, 21.4, 10.6))
        - stroke;
    let bottom_arm = sd_segment(px, py, 23.2, 15.4, 23.2, 17.8)
        .min(sd_segment(px, py, 23.2, 17.8, 21.4, 19.6))
        .min(sd_segment(px, py, 21.4, 19.6, 10.6, 19.6))
        - stroke;
    let head_right = sd_triangle(px, py, 19.6, 8.0, 23.8, 10.6, 19.6, 13.2) - 0.35;
    let head_left = sd_triangle(px, py, 12.4, 17.0, 8.2, 19.6, 12.4, 22.2) - 0.35;
    top_arm.min(bottom_arm).min(head_right).min(head_left)
}

fn sd_repeat_one_digit(px: f64, py: f64) -> f64 {
    let stem = sd_segment(px, py, 16.2, 13.1, 16.2, 17.2) - 0.85;
    let serif = sd_segment(px, py, 14.8, 14.1, 16.2, 13.1) - 0.75;
    stem.min(serif)
}

fn glyph_sample(glyph: Glyph, px: f64, py: f64) -> f64 {
    match glyph {
        Glyph::Play => sd_triangle(px, py, 10.5, 6.8, 24.2, 16.0, 10.5, 25.2) - 0.9,
        Glyph::Pause => sd_rounded_box(px, py, 11.4, 16.0, 2.5, 8.6, 1.1)
            .min(sd_rounded_box(px, py, 20.6, 16.0, 2.5, 8.6, 1.1)),
        Glyph::Previous => sd_rounded_box(px, py, 8.8, 16.0, 1.4, 7.6, 0.7)
            .min(sd_triangle(px, py, 23.2, 8.4, 12.2, 16.0, 23.2, 23.6) - 0.7),
        Glyph::Next => {
            sd_triangle(px, py, 8.8, 8.4, 19.8, 16.0, 8.8, 23.6)
                - 0.7.min(sd_rounded_box(px, py, 23.2, 16.0, 1.4, 7.6, 0.7))
        }
        Glyph::ShuffleOff => sd_shuffle_shape(px, py),
        Glyph::ShuffleOn => sd_shuffle_shape(px, py).min(sd_circle(px, py, 16.0, 25.0, 1.4)),
        Glyph::RepeatOff => sd_repeat_loop(px, py),
        Glyph::RepeatAll => sd_repeat_loop(px, py).min(sd_circle(px, py, 16.0, 25.0, 1.4)),
        Glyph::RepeatOne => sd_repeat_loop(px, py)
            .min(sd_repeat_one_digit(px, py))
            .min(sd_circle(px, py, 16.0, 25.0, 1.4)),
    }
}

/// An anti-aliased premultiplied BGRA bitmap, `size * size * 4` bytes.
pub fn render(glyph: Glyph, dark_background: bool, size: usize) -> Vec<u8> {
    let mut buf = vec![0u8; size * size * 4];
    let channel: u32 = if dark_background { 255 } else { 24 };
    let opacity_scale = if matches!(glyph, Glyph::ShuffleOff | Glyph::RepeatOff) {
        0.52
    } else {
        1.0
    };
    for y in 0..size {
        for x in 0..size {
            let sd = glyph_sample(glyph, x as f64 + 0.5, y as f64 + 0.5);
            let coverage = clamp01(0.5 - sd / 1.15) * opacity_scale;
            if coverage <= 0.0 {
                continue;
            }
            let alpha = (coverage * 255.0).round() as u32;
            let premul = if dark_background {
                alpha
            } else {
                (channel * alpha) / 255
            };
            let offset = (y * size + x) * 4;
            buf[offset] = premul as u8;
            buf[offset + 1] = premul as u8;
            buf[offset + 2] = premul as u8;
            buf[offset + 3] = alpha as u8;
        }
    }
    buf
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bitmaps_are_opaque_where_drawn() {
        let bitmap = render(Glyph::Play, true, ICON_SIZE);
        assert_eq!(bitmap.len(), ICON_SIZE * ICON_SIZE * 4);
        assert!(
            bitmap.chunks(4).any(|px| px[3] > 0),
            "the play triangle drew nothing"
        );
    }
}
