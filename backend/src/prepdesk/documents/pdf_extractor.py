import io
import logging
import re
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pymupdf
import pytesseract
from PIL import Image, ImageOps

from prepdesk.core.config import Settings, get_settings
from prepdesk.documents.storage import PrivateDocumentStorage
from prepdesk.documents.types import ExtractedPage, PageImageInfo, TextBlock

logger = logging.getLogger(__name__)

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
_MEANINGFUL_RE = re.compile(r"[A-Za-z0-9\u0900-\u097F]")
_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_LATIN_RE = re.compile(r"[A-Za-z]")
_CLEAN_WORD_RE = re.compile(r"[A-Za-z]{2,}")

# Legacy ASCII-mapped Hindi font families (never includes true Unicode fonts like Mangal/Noto/Lohit/Aparajita)
_LEGACY_HINDI_FONT_KEYWORDS = (
    "kruti",
    "kriti",
    "devlys",
    "chanakya",
    "walkman",
    "shusha",
    "aps-",
    "aps_",
    "dv-tt",
    "dv_tt",
    "dvot",
    "kundli",
    "agrasen",
    "subhash",
    "sulekh",
    "bhartiya",
    "shivaji",
    "saral",
)

# Signature tokens / punctuation-letter collisions characteristic of Kruti Dev, DevLys, Chanakya, or broken CMaps
_LEGACY_TOKEN_RE = re.compile(
    r"(?:\bmÙkj\b|dk\s+gS\\|gS\\|\bgSaA|\bfdl\b|\btutkfr\b|e/;|\bÁns|\bÒkjr|\b;¨tuk|\bfuEu|\bo\"kZ|\bfp=~)",
)
_LEGACY_EXT_CHARS = set("ÒÁÙ¨©¼½«~`")
_LEGACY_COLLISION_RE = re.compile(
    r"(?:https?://\S+)|([A-Za-z][\\~;`^&>\[\]{}¨©ÙÒÁ¼½«][A-Za-z]|[ÒÁÙ¨©¼½«][A-Za-z]{2,}|[A-Za-z]{2,}[\\~`])"
)


def normalize_digits(text: str) -> str:
    return text.translate(DEVANAGARI_DIGITS)


def _match_legacy_font_names(font_names: list[str] | None) -> list[str]:
    if not font_names:
        return []
    hits: list[str] = []
    for name in font_names:
        lower = name.lower()
        if any(kw in lower for kw in _LEGACY_HINDI_FONT_KEYWORDS):
            hits.append(name)
    return sorted(set(hits))


def _count_legacy_collisions(text: str) -> int:
    token_hits = len(_LEGACY_TOKEN_RE.findall(text))
    collision_hits = sum(1 for m in _LEGACY_COLLISION_RE.finditer(text) if m.group(1))
    return token_hits + collision_hits


def analyze_hindi_text_quality(text: str, font_names: list[str] | None = None) -> dict[str, Any]:
    """Analyze Unicode Devanagari coverage, legacy Hindi font clues, and text corruption risk."""
    dev_count = len(_DEVANAGARI_RE.findall(text))
    lat_count = len(_LATIN_RE.findall(text))
    rep_count = text.count("\ufffd")
    alpha_total = dev_count + lat_count
    dev_ratio = round(dev_count / alpha_total, 4) if alpha_total > 0 else 0.0

    legacy_font_hits = _match_legacy_font_names(font_names)
    legacy_sig_hits = _count_legacy_collisions(text)

    is_legacy_suspected = (
        (bool(legacy_font_hits) and (dev_count < 15 or legacy_sig_hits >= 2 or dev_ratio < 0.08))
        or (legacy_sig_hits >= 3 and dev_ratio < 0.08)
        or (dev_count == 0 and lat_count >= 50 and legacy_sig_hits >= max(4, lat_count // 40))
    )

    clean_word_chars = sum(len(w) for w in _CLEAN_WORD_RE.findall(text))
    readability_score = round(
        (dev_count * 2.0)
        + (clean_word_chars * 0.4)
        - (legacy_sig_hits * 25.0)
        - (rep_count * 15.0),
        2,
    )

    return {
        "devanagari_chars": dev_count,
        "latin_chars": lat_count,
        "replacement_chars": rep_count,
        "devanagari_ratio": dev_ratio,
        "legacy_font_hits": legacy_font_hits,
        "legacy_signature_hits": legacy_sig_hits,
        "is_legacy_hindi_suspected": is_legacy_suspected,
        "readability_score": readability_score,
    }


def detect_legacy_hindi_encoding(text: str, font_names: list[str] | None = None) -> dict[str, Any]:
    """Public helper returning encoding diagnostic flags for a PDF page's raw text and font list."""
    return analyze_hindi_text_quality(text, font_names)


def detect_language(text: str) -> str:
    dev_count = len(_DEVANAGARI_RE.findall(text))
    lat_count = len(_LATIN_RE.findall(text))
    total = dev_count + lat_count
    if total == 0:
        return "unknown"
    if dev_count >= 6 and lat_count >= 6 and min(dev_count, lat_count) / total >= 0.15:
        return "bilingual"
    if dev_count > 0 and dev_count >= lat_count:
        return "hi"
    if lat_count > 0:
        return "en"
    return "unknown"


def _order_blocks_reading_order(raw_blocks: list[tuple], page_width: float, page_height: float) -> list[TextBlock]:
    text_blocks = [
        TextBlock(
            text=str(block[4]).replace("\u00a0", " ").strip(),
            x0=float(block[0]),
            y0=float(block[1]),
            x1=float(block[2]),
            y1=float(block[3]),
        )
        for block in raw_blocks
        if len(block) >= 7 and int(block[6]) == 0 and str(block[4]).strip()
    ]
    if not text_blocks:
        return []

    midpoint = page_width * 0.5
    header_blocks: list[TextBlock] = []
    footer_blocks: list[TextBlock] = []
    left_blocks: list[TextBlock] = []
    right_blocks: list[TextBlock] = []
    spanning_blocks: list[TextBlock] = []

    for blk in text_blocks:
        if blk.y1 <= page_height * 0.12 and (blk.x1 - blk.x0) > page_width * 0.4:
            header_blocks.append(blk)
        elif blk.y0 >= page_height * 0.90 and (blk.x1 - blk.x0) > page_width * 0.4:
            footer_blocks.append(blk)
        elif blk.x1 <= page_width * 0.54:
            blk.column = 1
            left_blocks.append(blk)
        elif blk.x0 >= page_width * 0.46:
            blk.column = 2
            right_blocks.append(blk)
        else:
            spanning_blocks.append(blk)

    is_two_column = (
        len(left_blocks) >= 2
        and len(right_blocks) >= 2
        and len(spanning_blocks) <= max(1, (len(left_blocks) + len(right_blocks)) // 4)
        and max(b.x1 for b in left_blocks) <= midpoint + page_width * 0.06
        and min(b.x0 for b in right_blocks) >= midpoint - page_width * 0.06
    )

    if is_two_column:
        ordered = (
            sorted(header_blocks, key=lambda b: (b.y0, b.x0))
            + sorted(left_blocks + spanning_blocks, key=lambda b: (b.y0, b.x0))
            + sorted(right_blocks, key=lambda b: (b.y0, b.x0))
            + sorted(footer_blocks, key=lambda b: (b.y0, b.x0))
        )
        return ordered

    return sorted(text_blocks, key=lambda b: (round(b.y0, 1), round(b.x0, 1)))


def _extract_page_images(page: pymupdf.Page) -> list[PageImageInfo]:
    page_area = max(float(page.rect.width * page.rect.height), 1.0)
    infos: list[PageImageInfo] = []
    seen_rects: list[tuple[float, float, float, float]] = []

    for item in page.get_image_info(xrefs=True):
        bbox = item.get("bbox")
        if not bbox or len(bbox) < 4:
            continue
        x0, y0, x1, y1 = (float(v) for v in bbox[:4])
        w = max(0.0, x1 - x0)
        h = max(0.0, y1 - y0)
        if w < 28 or h < 28:
            continue
        area_ratio = (w * h) / page_area
        if area_ratio < 0.004:
            continue
        rect_tuple = (round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1))
        if rect_tuple in seen_rects:
            continue
        seen_rects.append(rect_tuple)
        infos.append(
            PageImageInfo(
                xref=int(item.get("xref") or 0),
                x0=x0,
                y0=y0,
                x1=x1,
                y1=y1,
                width=int(item.get("width") or w),
                height=int(item.get("height") or h),
                area_ratio=round(area_ratio, 4),
            )
        )
    return infos


def _needs_ocr(
    raw_text: str,
    images: list[PageImageInfo],
    min_chars: int,
    hindi_quality: dict[str, Any] | None = None,
) -> bool:
    if hindi_quality and hindi_quality.get("is_legacy_hindi_suspected"):
        return True
    meaningful_chars = len(_MEANINGFUL_RE.findall(raw_text))
    if meaningful_chars == 0:
        return True
    if meaningful_chars < min_chars and len(images) > 0:
        return True
    if raw_text.count("\ufffd") >= 3 and (len(images) > 0 or raw_text.count("\ufffd") >= 5):
        return True
    large_images = any(img.area_ratio >= 0.45 for img in images)
    if large_images and meaningful_chars < min_chars * 2:
        return True
    return False


def _preprocess_ocr_image(image: Image.Image) -> Image.Image:
    gray = image.convert("L")
    return ImageOps.autocontrast(gray)


def _run_ocr_with_fallbacks(image: Image.Image, languages: str, *, config: str = "") -> tuple[str, list[str]]:
    """Run Tesseract with progressive language fallback (configured -> hin -> eng)."""
    warnings: list[str] = []
    candidates: list[str] = [languages]
    if "+" in languages:
        parts = [p.strip() for p in languages.split("+") if p.strip()]
        if "hin" in parts and "hin" not in candidates:
            candidates.append("hin")
        if "eng" in parts and "eng" not in candidates:
            candidates.append("eng")
    elif languages != "eng":
        candidates.append("eng")

    last_error: Exception | None = None
    for idx, lang in enumerate(candidates):
        try:
            text = pytesseract.image_to_string(image, lang=lang, config=config).strip()
            if idx > 0:
                if lang == "eng":
                    warnings.append("ocr_fallback_english_only")
                elif lang == "hin":
                    warnings.append("ocr_fallback_hindi_only")
            return text, warnings
        except pytesseract.TesseractNotFoundError:
            raise
        except pytesseract.TesseractError as error:
            last_error = error
            continue

    if last_error is not None:
        raise last_error
    return "", warnings


def _run_ocr_on_page(page: pymupdf.Page, dpi: int, languages: str) -> tuple[str, bool, list[str]]:
    warnings: list[str] = []
    pix = page.get_pixmap(dpi=dpi, alpha=False)
    image = _preprocess_ocr_image(Image.open(io.BytesIO(pix.tobytes("png"))))
    try:
        ocr_text, lang_warnings = _run_ocr_with_fallbacks(image, languages)
        warnings.extend(w for w in lang_warnings if w not in warnings)
        return ocr_text, True, warnings
    except pytesseract.TesseractNotFoundError:
        logger.warning("Tesseract binary not found while OCRing page %s.", page.number + 1)
        warnings.append("ocr_engine_unavailable")
        return "", False, warnings
    except pytesseract.TesseractError as error:
        logger.warning("Tesseract OCR failed on page %s with %s: %s", page.number + 1, languages, error)
        warnings.append("ocr_failed")
        return "", False, warnings


def _run_column_aware_ocr(
    page: pymupdf.Page, dpi: int, languages: str, *, is_two_column: bool
) -> tuple[str, bool, list[str]]:
    if not is_two_column:
        return _run_ocr_on_page(page, dpi=dpi, languages=languages)

    warnings: list[str] = []
    width = float(page.rect.width)
    height = float(page.rect.height)
    col_rects = [
        pymupdf.Rect(0, 0, width * 0.51, height),
        pymupdf.Rect(width * 0.49, 0, width, height),
    ]
    outputs: list[str] = []
    for col_rect in col_rects:
        pix = page.get_pixmap(clip=col_rect, dpi=dpi, alpha=False)
        image = _preprocess_ocr_image(Image.open(io.BytesIO(pix.tobytes("png"))))
        try:
            txt, lang_warnings = _run_ocr_with_fallbacks(image, languages, config="--psm 4")
            for w in lang_warnings:
                if w not in warnings:
                    warnings.append(w)
            if txt:
                outputs.append(txt)
        except pytesseract.TesseractNotFoundError:
            logger.warning("Tesseract binary not found while OCRing page %s.", page.number + 1)
            return "", False, ["ocr_engine_unavailable"]
        except pytesseract.TesseractError as error:
            logger.warning("Tesseract column OCR failed on page %s: %s", page.number + 1, error)
            if "ocr_failed" not in warnings:
                warnings.append("ocr_failed")
            return "", False, warnings

    return "\n".join(outputs).strip(), True, warnings


def _is_corrupted_span(span_text: str, font_name: str) -> bool:
    if not span_text or not span_text.strip():
        return False
    # True Unicode Devanagari text never needs legacy-font span replacement
    if _DEVANAGARI_RE.search(span_text):
        return False
    # Preserve pure numbers / brackets / punctuation cleanly
    if not _LATIN_RE.search(span_text) and not any(ch in _LEGACY_EXT_CHARS for ch in span_text):
        return False
    font_lower = font_name.lower()
    if any(kw in font_lower for kw in _LEGACY_HINDI_FONT_KEYWORDS):
        return True
    if _count_legacy_collisions(span_text) > 0:
        return True
    return False


def _order_dict_blocks(raw_dict_blocks: list[dict[str, Any]], page_width: float, page_height: float) -> list[dict[str, Any]]:
    text_blocks = [
        blk
        for blk in raw_dict_blocks
        if blk.get("type") == 0 and blk.get("lines") and len(blk.get("bbox", ())) >= 4
    ]
    if not text_blocks:
        return []

    midpoint = page_width * 0.5
    header_blocks: list[dict[str, Any]] = []
    footer_blocks: list[dict[str, Any]] = []
    left_blocks: list[dict[str, Any]] = []
    right_blocks: list[dict[str, Any]] = []
    spanning_blocks: list[dict[str, Any]] = []

    for blk in text_blocks:
        x0, y0, x1, y1 = (float(v) for v in blk["bbox"][:4])
        if y1 <= page_height * 0.12 and (x1 - x0) > page_width * 0.4:
            header_blocks.append(blk)
        elif y0 >= page_height * 0.90 and (x1 - x0) > page_width * 0.4:
            footer_blocks.append(blk)
        elif x1 <= page_width * 0.54:
            blk["_col"] = 1
            left_blocks.append(blk)
        elif x0 >= page_width * 0.46:
            blk["_col"] = 2
            right_blocks.append(blk)
        else:
            blk["_col"] = 0
            spanning_blocks.append(blk)

    is_two_column = (
        len(left_blocks) >= 2
        and len(right_blocks) >= 2
        and len(spanning_blocks) <= max(1, (len(left_blocks) + len(right_blocks)) // 4)
        and max(float(b["bbox"][2]) for b in left_blocks) <= midpoint + page_width * 0.06
        and min(float(b["bbox"][0]) for b in right_blocks) >= midpoint - page_width * 0.06
    )

    if is_two_column:
        return (
            sorted(header_blocks, key=lambda b: (float(b["bbox"][1]), float(b["bbox"][0])))
            + sorted(left_blocks + spanning_blocks, key=lambda b: (float(b["bbox"][1]), float(b["bbox"][0])))
            + sorted(right_blocks, key=lambda b: (float(b["bbox"][1]), float(b["bbox"][0])))
            + sorted(footer_blocks, key=lambda b: (float(b["bbox"][1]), float(b["bbox"][0])))
        )
    return sorted(text_blocks, key=lambda b: (round(float(b["bbox"][1]), 1), round(float(b["bbox"][0]), 1)))


def _run_legacy_span_montage_ocr(
    page: pymupdf.Page,
    *,
    dpi: int,
    languages: str,
) -> tuple[str, str, list[TextBlock], float | None, bool, list[str]]:
    """Render page once, batch all legacy-Hindi span runs into a padded montage, and OCR in minimal Tesseract calls."""
    width = float(page.rect.width)
    height = float(page.rect.height)
    page_dict = page.get_text("dict")
    ordered_blocks = _order_dict_blocks(page_dict.get("blocks", []), width, height)
    if not ordered_blocks:
        return "", "", [], None, True, []

    line_entries: list[dict[str, Any]] = []
    has_any_corrupted_span = False

    for blk in ordered_blocks:
        raw_blk_lines = [ln for ln in blk.get("lines", []) if len(ln.get("bbox", ())) >= 4]
        # Cluster lines on the same visual horizontal baseline without integer grid-boundary glitches
        raw_blk_lines.sort(key=lambda ln: float(ln["bbox"][1]))
        blk_lines: list[dict[str, Any]] = []
        idx = 0
        while idx < len(raw_blk_lines):
            group = [raw_blk_lines[idx]]
            anchor_mid = (float(raw_blk_lines[idx]["bbox"][1]) + float(raw_blk_lines[idx]["bbox"][3])) / 2.0
            j = idx + 1
            while j < len(raw_blk_lines):
                cand_mid = (float(raw_blk_lines[j]["bbox"][1]) + float(raw_blk_lines[j]["bbox"][3])) / 2.0
                if abs(cand_mid - anchor_mid) <= 7.0:
                    group.append(raw_blk_lines[j])
                    j += 1
                else:
                    break
            group.sort(key=lambda ln: float(ln["bbox"][0]))
            blk_lines.extend(group)
            idx = j
        col = int(blk.get("_col") or 0)
        for ln in blk_lines:
            spans = ln.get("spans", [])
            if not spans:
                continue
            parts: list[tuple[bool, list[dict[str, Any]]]] = []
            buf: list[dict[str, Any]] = []
            buf_corrupted: bool | None = None
            for sp in spans:
                txt = str(sp.get("text") or "").replace("\u00a0", " ")
                if not txt.strip():
                    if buf:
                        buf.append({**sp, "text": txt})
                    continue
                corrupted = _is_corrupted_span(txt, str(sp.get("font") or ""))
                if corrupted:
                    has_any_corrupted_span = True
                if buf_corrupted is None or buf_corrupted == corrupted:
                    buf.append({**sp, "text": txt})
                    buf_corrupted = corrupted
                else:
                    parts.append((buf_corrupted, buf))
                    buf = [{**sp, "text": txt}]
                    buf_corrupted = corrupted
            if buf and buf_corrupted is not None:
                parts.append((buf_corrupted, buf))
            if parts:
                line_entries.append(
                    {
                        "col": col,
                        "bbox": ln["bbox"],
                        "parts": parts,
                    }
                )

    if not has_any_corrupted_span:
        return "", "", [], None, True, []

    render_dpi = max(dpi, 250)
    scale = render_dpi / 72.0
    pix = page.get_pixmap(dpi=render_dpi, alpha=False)
    full_img = _preprocess_ocr_image(Image.open(io.BytesIO(pix.tobytes("png"))))

    crops: list[Image.Image] = []
    crop_indices: list[tuple[int, int]] = []
    for li, entry in enumerate(line_entries):
        for pi, (is_corrupted, spans) in enumerate(entry["parts"]):
            if not is_corrupted:
                continue
            sx0 = max(0, int(min(float(s["bbox"][0]) for s in spans) * scale))
            sy0 = max(0, int(min(float(s["bbox"][1]) for s in spans) * scale) - 1)
            sx1 = min(full_img.width, int(max(float(s["bbox"][2]) for s in spans) * scale) + 1)
            sy1 = min(full_img.height, int(max(float(s["bbox"][3]) for s in spans) * scale) + 1)
            if sx1 - sx0 < 2 or sy1 - sy0 < 2:
                crops.append(Image.new("L", (24, 24), 255))
            else:
                crops.append(full_img.crop((sx0, sy0, sx1, sy1)))
            crop_indices.append((li, pi))

    if not crops:
        return "", "", [], None, True, []

    # OCR montage in chunks <= 4500px height so Tesseract stays responsive and accurate
    slot_texts: list[str] = ["" for _ in crops]
    confs: list[float] = []
    warnings: list[str] = []
    pad_y = 26
    chunk_start = 0

    while chunk_start < len(crops):
        chunk_crops: list[Image.Image] = []
        chunk_rects: list[tuple[int, int]] = []
        max_w = 120
        cur_y = 20
        idx = chunk_start
        while idx < len(crops):
            c = crops[idx]
            if chunk_crops and cur_y + c.height + pad_y > 4500:
                break
            chunk_rects.append((cur_y, cur_y + c.height))
            chunk_crops.append(c)
            max_w = max(max_w, c.width + 40)
            cur_y += c.height + pad_y
            idx += 1

        montage = Image.new("L", (max_w, cur_y), 255)
        for c, (sy, _ey) in zip(chunk_crops, chunk_rects):
            montage.paste(c, (20, sy))

        try:
            data = pytesseract.image_to_data(
                montage,
                lang=languages,
                config="--psm 6",
                output_type=pytesseract.Output.DICT,
            )
        except pytesseract.TesseractNotFoundError:
            logger.warning("Tesseract binary not found while OCRing page %s.", page.number + 1)
            return "", "", [], None, False, ["ocr_engine_unavailable"]
        except pytesseract.TesseractError as error:
            logger.warning("Tesseract montage OCR failed on page %s: %s", page.number + 1, error)
            if "hin" in languages and "eng" not in languages:
                return "", "", [], None, False, ["ocr_failed"]
            try:
                data = pytesseract.image_to_data(
                    montage,
                    lang="hin",
                    config="--psm 6",
                    output_type=pytesseract.Output.DICT,
                )
            except Exception:
                return "", "", [], None, False, ["ocr_failed"]

        bucket_words: list[list[str]] = [[] for _ in chunk_crops]
        n_items = len(data.get("text", []))
        for i in range(n_items):
            word = str(data["text"][i]).strip()
            if not word:
                continue
            conf_val = float(data["conf"][i]) if str(data["conf"][i]).lstrip("-").isdigit() else -1.0
            if conf_val >= 0:
                confs.append(conf_val)
            cy = float(data["top"][i]) + float(data["height"][i]) / 2.0
            for local_i, (sy, ey) in enumerate(chunk_rects):
                if sy - 12 <= cy <= ey + 12:
                    bucket_words[local_i].append(word)
                    break

        for local_i, words in enumerate(bucket_words):
            slot_texts[chunk_start + local_i] = " ".join(words).strip()

        chunk_start = idx

    slot_map = {key: txt for key, txt in zip(crop_indices, slot_texts, strict=True)}
    reconstructed_lines: list[str] = []
    updated_blocks: list[TextBlock] = []
    pure_ocr_lines = [s for s in slot_texts if s]

    for li, entry in enumerate(line_entries):
        line_chunks: list[str] = []
        for pi, (is_corrupted, spans) in enumerate(entry["parts"]):
            if not is_corrupted:
                line_chunks.append("".join(str(s["text"]) for s in spans))
            else:
                ocr_part = slot_map.get((li, pi), "")
                if ocr_part:
                    line_chunks.append(ocr_part)
                else:
                    line_chunks.append("".join(str(s["text"]) for s in spans))
        joined = " ".join(chunk.strip() for chunk in line_chunks if chunk.strip())
        if joined:
            reconstructed_lines.append(joined)
            bx0, by0, bx1, by1 = (float(v) for v in entry["bbox"][:4])
            updated_blocks.append(
                TextBlock(
                    text=joined,
                    x0=bx0,
                    y0=by0,
                    x1=bx1,
                    y1=by1,
                    column=int(entry["col"]),
                )
            )

    mean_conf = round(sum(confs) / len(confs), 2) if confs else None
    return (
        "\n".join(reconstructed_lines).strip(),
        "\n".join(pure_ocr_lines).strip(),
        updated_blocks,
        mean_conf,
        True,
        warnings,
    )


def _extract_inline_bitmap_lines_ocr(
    page: pymupdf.Page,
    existing_blocks: list[TextBlock],
    *,
    dpi: int,
    languages: str,
) -> tuple[str, str, list[TextBlock], bool, list[str]]:
    """OCR small line-height image strips (e.g. Hindi text rendered as bitmap strips in CIDFont bilingual PDFs)."""
    width = float(page.rect.width)
    height = float(page.rect.height)
    rawdict = page.get_text("rawdict")
    raw_img_rects: list[tuple[float, float, float, float, int]] = []

    for blk in rawdict.get("blocks", []):
        if blk.get("type") != 1:
            continue
        bbox = blk.get("bbox")
        if not bbox or len(bbox) < 4:
            continue
        x0, y0, x1, y1 = (float(v) for v in bbox[:4])
        bw = x1 - x0
        bh = y1 - y0
        if not (6.5 <= bh <= 40.0 and bw >= 24.0):
            continue
        col = 1 if x1 <= width * 0.54 else (2 if x0 >= width * 0.46 else 0)
        raw_img_rects.append((x0, y0, x1, y1, col))

    if len(raw_img_rects) < 2:
        return "", "", [], True, []

    # Merge tiny inline strips on the same column + visual line
    raw_img_rects.sort(key=lambda r: (r[4], r[1], r[0]))
    merged_rects: list[tuple[float, float, float, float, int]] = []
    for x0, y0, x1, y1, col in raw_img_rects:
        if merged_rects:
            px0, py0, px1, py1, pcol = merged_rects[-1]
            same_col = pcol == col
            vertical_overlap = min(y1, py1) - max(y0, py0) >= min(y1 - y0, py1 - py0) * 0.35
            close_horz = x0 <= px1 + 18.0
            if same_col and vertical_overlap and close_horz:
                merged_rects[-1] = (min(px0, x0), min(py0, y0), max(px1, x1), max(py1, y1), col)
                continue
        merged_rects.append((x0, y0, x1, y1, col))

    render_dpi = max(dpi, 260)
    scale = render_dpi / 72.0
    pix = page.get_pixmap(dpi=render_dpi, alpha=False)
    full_img = _preprocess_ocr_image(Image.open(io.BytesIO(pix.tobytes("png"))))

    crops: list[Image.Image] = []
    meta_rects: list[tuple[float, float, float, float, int]] = []
    for x0, y0, x1, y1, col in merged_rects:
        sx0 = max(0, int(x0 * scale) - 3)
        sy0 = max(0, int(y0 * scale) - 2)
        sx1 = min(full_img.width, int(x1 * scale) + 3)
        sy1 = min(full_img.height, int(y1 * scale) + 2)
        if sx1 - sx0 < 6 or sy1 - sy0 < 6:
            continue
        crops.append(full_img.crop((sx0, sy0, sx1, sy1)))
        meta_rects.append((x0, y0, x1, y1, col))

    if not crops:
        return "", "", [], True, []

    slot_texts: list[str] = ["" for _ in crops]
    warnings: list[str] = []
    pad_y = 26
    chunk_start = 0

    while chunk_start < len(crops):
        chunk_crops: list[Image.Image] = []
        chunk_rects: list[tuple[int, int]] = []
        max_w = 120
        cur_y = 20
        idx = chunk_start
        while idx < len(crops):
            c = crops[idx]
            if chunk_crops and cur_y + c.height + pad_y > 4500:
                break
            chunk_rects.append((cur_y, cur_y + c.height))
            chunk_crops.append(c)
            max_w = max(max_w, c.width + 40)
            cur_y += c.height + pad_y
            idx += 1

        montage = Image.new("L", (max_w, cur_y), 255)
        for c, (sy, _ey) in zip(chunk_crops, chunk_rects):
            montage.paste(c, (20, sy))

        try:
            data = pytesseract.image_to_data(
                montage,
                lang=languages,
                config="--psm 6",
                output_type=pytesseract.Output.DICT,
            )
        except pytesseract.TesseractNotFoundError:
            logger.warning("Tesseract binary not found during inline bitmap OCR on page %s.", page.number + 1)
            return "", "", [], False, ["ocr_engine_unavailable"]
        except pytesseract.TesseractError:
            try:
                data = pytesseract.image_to_data(
                    montage,
                    lang="hin",
                    config="--psm 6",
                    output_type=pytesseract.Output.DICT,
                )
            except Exception:
                return "", "", [], False, ["ocr_failed"]

        bucket_words: list[list[str]] = [[] for _ in chunk_crops]
        n_items = len(data.get("text", []))
        for i in range(n_items):
            word = str(data["text"][i]).strip()
            if not word:
                continue
            cy = float(data["top"][i]) + float(data["height"][i]) / 2.0
            for local_i, (sy, ey) in enumerate(chunk_rects):
                if sy - 12 <= cy <= ey + 12:
                    bucket_words[local_i].append(word)
                    break

        for local_i, words in enumerate(bucket_words):
            slot_texts[chunk_start + local_i] = " ".join(words).strip()
        chunk_start = idx

    bitmap_blocks: list[TextBlock] = []
    ocr_only_lines: list[str] = []
    for txt, (x0, y0, x1, y1, col) in zip(slot_texts, meta_rects, strict=True):
        if txt and _MEANINGFUL_RE.search(txt):
            ocr_only_lines.append(txt)
            bitmap_blocks.append(TextBlock(text=txt, x0=x0, y0=y0, x1=x1, y1=y1, column=col))

    if not bitmap_blocks:
        return "", "", [], True, warnings

    combined = list(existing_blocks) + bitmap_blocks
    raw_tuples = [(b.x0, b.y0, b.x1, b.y1, b.text, 0, 0) for b in combined]
    ordered = _order_blocks_reading_order(raw_tuples, width, height)
    final_text = "\n".join(b.text for b in ordered if b.text.strip()).strip()
    return final_text, "\n".join(ocr_only_lines).strip(), ordered, True, warnings


def extract_pdf_pages(
    pdf_path: Path,
    settings: Settings | None = None,
    progress_callback: Callable[[int, int, int], None] | None = None,
) -> list[ExtractedPage]:
    """Extract per-page text blocks, embedded image locations, and adaptive Hindi-aware OCR text."""
    active = settings or get_settings()
    doc = pymupdf.open(pdf_path)
    pages: list[ExtractedPage] = []
    ocr_pages = 0

    try:
        total_pages = doc.page_count
        for index in range(total_pages):
            page = doc.load_page(index)
            page_num = index + 1
            width = float(page.rect.width)
            height = float(page.rect.height)

            blocks = _order_blocks_reading_order(page.get_text("blocks"), width, height)
            raw_text = "\n".join(blk.text for blk in blocks)
            if not raw_text.strip():
                raw_text = page.get_text("text").replace("\u00a0", " ").strip()

            detected_fonts = sorted(
                {str(font_entry[3]) for font_entry in page.get_fonts(full=True) if len(font_entry) >= 4 and font_entry[3]}
            )
            images = _extract_page_images(page)
            raw_quality = analyze_hindi_text_quality(raw_text, detected_fonts)

            page_warnings: list[str] = []
            ocr_used = False
            ocr_available = True
            ocr_text_record = ""
            extraction_method = "text_layer"
            final_text = raw_text
            mean_ocr_conf: float | None = None

            if _needs_ocr(raw_text, images, active.ocr_min_chars_per_page, raw_quality):
                is_legacy_suspected = bool(raw_quality["is_legacy_hindi_suspected"])
                is_two_col = any(b.column == 1 for b in blocks) and any(b.column == 2 for b in blocks)
                candidate_text = ""
                candidate_blocks: list[TextBlock] = []
                ocr_warnings: list[str] = []

                if is_legacy_suspected:
                    use_span_montage = bool(raw_quality["legacy_font_hits"])
                    if use_span_montage:
                        (
                            reconstructed,
                            pure_ocr,
                            span_blocks,
                            mean_ocr_conf,
                            ocr_available,
                            ocr_warnings,
                        ) = _run_legacy_span_montage_ocr(
                            page,
                            dpi=active.ocr_render_dpi,
                            languages=active.ocr_languages,
                        )
                        if reconstructed:
                            cand_q = analyze_hindi_text_quality(reconstructed, [])
                            if cand_q["legacy_signature_hits"] == 0 or cand_q["devanagari_chars"] >= 10:
                                candidate_text = reconstructed
                                ocr_text_record = pure_ocr or reconstructed
                                candidate_blocks = span_blocks
                                extraction_method = "ocr_legacy_hindi_span_override"
                    if not candidate_text and ocr_available:
                        col_ocr, ocr_available, ocr_warnings = _run_column_aware_ocr(
                            page,
                            dpi=max(active.ocr_render_dpi, 250),
                            languages=active.ocr_languages,
                            is_two_column=is_two_col,
                        )
                        candidate_text = col_ocr
                        ocr_text_record = col_ocr
                        extraction_method = "ocr_legacy_hindi_override"
                else:
                    col_ocr, ocr_available, ocr_warnings = _run_column_aware_ocr(
                        page,
                        dpi=active.ocr_render_dpi,
                        languages=active.ocr_languages,
                        is_two_column=is_two_col,
                    )
                    candidate_text = col_ocr
                    ocr_text_record = col_ocr
                    extraction_method = "ocr_scanned"

                page_warnings.extend(w for w in ocr_warnings if w not in page_warnings)

                if candidate_text:
                    if is_legacy_suspected:
                        cand_quality = analyze_hindi_text_quality(candidate_text, [])
                        ocr_better = (
                            cand_quality["devanagari_chars"] > raw_quality["devanagari_chars"]
                            or cand_quality["readability_score"] > raw_quality["readability_score"]
                        )
                        if ocr_better:
                            ocr_used = True
                            ocr_pages += 1
                            final_text = candidate_text
                            if candidate_blocks:
                                blocks = candidate_blocks
                            if "legacy_hindi_font_detected" not in page_warnings:
                                page_warnings.append("legacy_hindi_font_detected")
                        else:
                            extraction_method = "text_fallback"
                            for warn in ("legacy_hindi_font_detected", "suspicious_hindi_ocr"):
                                if warn not in page_warnings:
                                    page_warnings.append(warn)
                    else:
                        ocr_used = True
                        ocr_pages += 1
                        final_text = candidate_text
                        if not blocks:
                            blocks = [
                                TextBlock(
                                    text=line.strip(),
                                    x0=0.0,
                                    y0=float(idx * 18),
                                    x1=width,
                                    y1=float((idx + 1) * 18),
                                )
                                for idx, line in enumerate(candidate_text.splitlines())
                                if line.strip()
                            ]
                else:
                    if is_legacy_suspected:
                        extraction_method = "text_fallback"
                        for warn in ("legacy_hindi_font_detected", "suspicious_hindi_encoding"):
                            if warn not in page_warnings:
                                page_warnings.append(warn)
                    elif not raw_text.strip():
                        ocr_used = True
                        ocr_pages += 1
                        extraction_method = "ocr_scanned"
                        page_warnings.append("page_text_empty")
            elif raw_quality["devanagari_chars"] == 0 and len(blocks) >= 2:
                # Some bilingual books (e.g. math PDFs) embed Hindi lines as thin raster strips alongside digital English text.
                (
                    merged_text,
                    pure_bm_ocr,
                    merged_blocks,
                    bm_ocr_available,
                    bm_warnings,
                ) = _extract_inline_bitmap_lines_ocr(
                    page,
                    blocks,
                    dpi=active.ocr_render_dpi,
                    languages=active.ocr_languages,
                )
                ocr_available = ocr_available and bm_ocr_available
                page_warnings.extend(w for w in bm_warnings if w not in page_warnings)
                if merged_text and pure_bm_ocr:
                    bm_quality = analyze_hindi_text_quality(pure_bm_ocr, [])
                    if bm_quality["devanagari_chars"] >= 6:
                        ocr_used = True
                        ocr_pages += 1
                        final_text = merged_text
                        ocr_text_record = pure_bm_ocr
                        blocks = merged_blocks
                        extraction_method = "ocr_inline_bitmap_hindi"

            final_quality = analyze_hindi_text_quality(final_text, [])
            if raw_quality["is_legacy_hindi_suspected"] and ocr_used:
                if (
                    final_quality["legacy_signature_hits"] >= 2
                    or final_quality["replacement_chars"] >= 2
                    or (final_quality["devanagari_chars"] < 8 and final_quality["latin_chars"] > 30)
                    or (mean_ocr_conf is not None and mean_ocr_conf < 58.0)
                ):
                    for warn in ("suspicious_hindi_ocr", "ocr_low_confidence"):
                        if warn not in page_warnings:
                            page_warnings.append(warn)
            elif ocr_used and final_quality["devanagari_chars"] > 0 and final_quality["replacement_chars"] >= 3:
                for warn in ("suspicious_hindi_ocr", "ocr_low_confidence"):
                    if warn not in page_warnings:
                        page_warnings.append(warn)

            hindi_quality_meta = {
                "raw": raw_quality,
                "final": final_quality,
                "extraction_method": extraction_method,
                "mean_ocr_confidence": mean_ocr_conf,
            }

            char_count = len(_MEANINGFUL_RE.findall(final_text))
            pages.append(
                ExtractedPage(
                    page_number=page_num,
                    width=width,
                    height=height,
                    raw_text=raw_text,
                    text=final_text,
                    ocr_text=ocr_text_record,
                    extraction_method=extraction_method,
                    detected_fonts=detected_fonts,
                    hindi_quality=hindi_quality_meta,
                    blocks=blocks,
                    images=images,
                    ocr_used=ocr_used,
                    ocr_available=ocr_available,
                    char_count=char_count,
                    warnings=page_warnings,
                )
            )
            if progress_callback is not None:
                progress_callback(page_num, total_pages, ocr_pages)
    finally:
        doc.close()

    return pages


def extract_question_crops(
    pdf_path: Path,
    paper_id: uuid.UUID,
    storage: PrivateDocumentStorage,
    pages_by_num: dict[int, ExtractedPage],
    questions: list[Any],
) -> None:
    """Associate embedded images on pages with matching questions and save private PNG crops."""
    pages_with_diagrams: dict[int, list[PageImageInfo]] = {}
    for page_num, page in pages_by_num.items():
        diagrams = [
            img
            for img in page.images
            if not (page.ocr_used and img.area_ratio >= 0.70)
        ]
        if diagrams:
            pages_with_diagrams[page_num] = diagrams

    if not pages_with_diagrams:
        return

    doc = pymupdf.open(pdf_path)
    try:
        saved_by_xref: dict[tuple[int, int, int], dict[str, Any]] = {}
        for question in questions:
            page_num = question.page_start
            diagrams = pages_with_diagrams.get(page_num, [])
            if not diagrams:
                continue

            matched: list[PageImageInfo] = []
            if question.y_start is not None and question.y_end is not None:
                y0 = question.y_start - 12.0
                y1 = question.y_end + 12.0
                for img in diagrams:
                    if img.y1 >= y0 and img.y0 <= y1:
                        matched.append(img)

            if not matched and len(diagrams) == 1:
                text_lower = (question.question_text or "").lower()
                if any(
                    cue in text_lower
                    for cue in ("figure", "diagram", "graph", "chart", "shown below", "given below", "चित्र", "आकृति", "ग्राफ")
                ):
                    matched.append(diagrams[0])

            if not matched and not (question.question_text or "").strip() and len(diagrams) > 0:
                matched.append(diagrams[0])

            fitz_page = doc.load_page(page_num - 1)
            for img in matched:
                cache_key = (page_num, int(img.x0), int(img.y0))
                if cache_key not in saved_by_xref:
                    clip = pymupdf.Rect(img.x0, img.y0, img.x1, img.y1) & fitz_page.rect
                    if clip.is_empty or clip.width < 16 or clip.height < 16:
                        continue
                    pix = fitz_page.get_pixmap(clip=clip, dpi=180, alpha=False)
                    asset_id = uuid.uuid4().hex
                    storage_key = storage.save_asset_png(paper_id, asset_id, pix.tobytes("png"))
                    saved_by_xref[cache_key] = {
                        "asset_id": asset_id,
                        "storage_key": storage_key,
                        "page": page_num,
                        "bbox": [round(clip.x0, 1), round(clip.y0, 1), round(clip.x1, 1), round(clip.y1, 1)],
                        "kind": "diagram",
                    }
                ref = saved_by_xref[cache_key]
                if ref not in question.source_image_refs:
                    question.source_image_refs.append(ref)
    finally:
        doc.close()
