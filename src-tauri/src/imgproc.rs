//! Images put into notes are shrunk here, in the native process: long side at most 2560 px,
//! photos as JPEG, screenshots and images with transparency as PNG, rotated upright from the
//! camera's EXIF orientation. Doing this in the web view meant decoding a full-size photo there
//! and passing it back and forth as base64 text, several copies of a big image at once, which
//! could take the web view down.
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageDecoder, ImageFormat, ImageReader, Limits};
use std::io::Cursor;

pub const MAX_SIDE: u32 = 2560;

pub struct Shrunk {
    pub bytes: Vec<u8>,
    pub ext: &'static str,
}

/// Kept as they are: animations, vector images and formats the decoder doesn't know.
pub fn keep_as_is(ext: &str) -> bool {
    matches!(ext.to_ascii_lowercase().as_str(), "gif" | "svg" | "heic" | "heif" | "avif" | "ico")
}

/// A smaller version of an image, or None when the original should be kept (small enough
/// already, not decodable, or shrinking wouldn't save anything).
pub fn shrink(bytes: &[u8], ext_hint: &str, max_side: u32) -> Option<Shrunk> {
    if keep_as_is(ext_hint) {
        return None;
    }
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let format = reader.format()?;
    if matches!(format, ImageFormat::Gif | ImageFormat::Ico) {
        return None;
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(40_000);
    limits.max_image_height = Some(40_000);
    limits.max_alloc = Some(2 * 1024 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().ok()?;
    let orientation = decoder.orientation().ok();
    let mut img = DynamicImage::from_decoder(decoder).ok()?;
    if let Some(o) = orientation {
        img.apply_orientation(o);
    }
    let (w, h) = img.dimensions();
    let long = w.max(h);
    let rotated = orientation.is_some_and(|o| o != image::metadata::Orientation::NoTransforms);
    if long <= max_side && bytes.len() < 1_500_000 && !rotated {
        return None;
    }
    if long > max_side {
        let scale = max_side as f64 / long as f64;
        let nw = ((w as f64 * scale).round() as u32).max(1);
        let nh = ((h as f64 * scale).round() as u32).max(1);
        img = img.resize_exact(nw, nh, FilterType::CatmullRom);
    }
    let keep_png = format == ImageFormat::Png && (img.color().has_alpha() || bytes.len() < 3_000_000);
    let mut out = Vec::new();
    let ext = if keep_png {
        img.write_with_encoder(PngEncoder::new(&mut out)).ok()?;
        "png"
    } else {
        // JPEG has no transparency: flatten onto white.
        let rgb = if img.color().has_alpha() {
            let rgba = img.to_rgba8();
            let mut bg = image::RgbImage::from_pixel(rgba.width(), rgba.height(), image::Rgb([255, 255, 255]));
            for (x, y, p) in rgba.enumerate_pixels() {
                let a = p[3] as u32;
                let px = bg.get_pixel_mut(x, y);
                for c in 0..3 {
                    px[c] = ((p[c] as u32 * a + 255 * (255 - a)) / 255) as u8;
                }
            }
            bg
        } else {
            img.to_rgb8()
        };
        DynamicImage::ImageRgb8(rgb).write_with_encoder(JpegEncoder::new_with_quality(&mut out, 86)).ok()?;
        "jpg"
    };
    if out.len() >= bytes.len() && long <= max_side && !rotated {
        return None;
    }
    Some(Shrunk { bytes: out, ext })
}

/// "photo.HEIC" → "photo", the stem used for the new file name.
pub fn stem(name: &str) -> &str {
    match name.rsplit_once('.') {
        Some((s, _)) if !s.is_empty() => s,
        _ => name,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shrinks_a_big_image_and_keeps_a_small_one() {
        let big = DynamicImage::ImageRgb8(image::RgbImage::from_fn(4000, 1000, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 128])));
        let mut png = Vec::new();
        big.write_with_encoder(PngEncoder::new(&mut png)).unwrap();
        let s = shrink(&png, "png", MAX_SIDE).expect("shrunk");
        let out = image::load_from_memory(&s.bytes).unwrap();
        assert_eq!(out.dimensions(), (2560, 640));

        let small = DynamicImage::ImageRgb8(image::RgbImage::new(200, 100));
        let mut p2 = Vec::new();
        small.write_with_encoder(PngEncoder::new(&mut p2)).unwrap();
        assert!(shrink(&p2, "png", MAX_SIDE).is_none());
        assert!(shrink(b"not an image", "png", MAX_SIDE).is_none());
        assert!(shrink(&p2, "gif", MAX_SIDE).is_none());
    }
}
