import re
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from prepdesk.documents.pdf_extractor import detect_legacy_hindi_encoding
from prepdesk.models.catalog import Subject, Topic
from prepdesk.models.content import Question, QuestionTopic

_DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

# Hierarchical Subject -> Topic/Subtopic syllabus taxonomy (bilingual EN + HI)
# Matching uses word/script boundaries and subject-first context disambiguation.
_SUBJECT_TAXONOMY: list[dict[str, Any]] = [
    {
        "subject_code": "mathematics",
        "subject_en": "Mathematics",
        "subject_hi": "गणित",
        "subject_cues": (
            "mathematics", "maths", "गणित", "find x", "find the value of",
            "equal to", "solve", "calculate", "rs.", "₹", "रुपये",
        ),
        "topics": [
            {
                "topic_code": "percentages_profit_loss",
                "topic_en": "Percentages, Profit & Ratio",
                "topic_hi": "प्रतिशत, लाभ-हानि एवं अनुपात",
                "subtopic": "Percentage, Profit/Loss, SI/CI & Ratio",
                "strong": (
                    "percentage", "per cent", "profit", "loss", "simple interest",
                    "compound interest", "discount", "ratio", "proportion",
                    "average", "प्रतिशत", "लाभ", "हानि", "औसत", "अनुपात", "ब्याज", "बचत",
                ),
                "weak": ("save", "spending", "earning", "is what percent", "% of", "समानुपात"),
            },
            {
                "topic_code": "algebra",
                "topic_en": "Algebra",
                "topic_hi": "बीजगणित",
                "subtopic": "Equations & Polynomials",
                "strong": (
                    "algebra", "polynomial", "quadratic", "linear equation",
                    "factorize", "exponent", "raised to the power", "to the power",
                    "बीजगणित", "समीकरण", "बहुपद", "घातांक",
                ),
                "weak": ("roots of", "x^2", "coefficient"),
            },
            {
                "topic_code": "geometry",
                "topic_en": "Geometry & Mensuration",
                "topic_hi": "ज्यामिति एवं क्षेत्रमिति",
                "subtopic": "Shapes, Angles, Area & Volume",
                "strong": (
                    "geometry", "triangle", "circle", "chord", "tangent",
                    "polygon", "perpendicular", "mensuration", "cylinder",
                    "cone", "sphere", "perimeter", "ज्यामिति", "त्रिभुज", "वृत्त", "कोण", "क्षेत्रफल", "आयतन",
                ),
                "weak": ("angle", "parallel", "diagonal", "भुजा"),
            },
            {
                "topic_code": "trigonometry",
                "topic_en": "Trigonometry",
                "topic_hi": "त्रिकोणमिति",
                "subtopic": "Identities, Heights & Distances",
                "strong": (
                    "trigonometry", "sin", "cos", "tan", "cosec", "sec", "cot",
                    "त्रिकोणमिति", "ऊँचाई और दूरी",
                ),
                "weak": ("theta", "θ", "elevation", "depression"),
            },
            {
                "topic_code": "time_work_speed",
                "topic_en": "Time, Work & Speed",
                "topic_hi": "समय, कार्य एवं चाल",
                "subtopic": "Work Rates, Trains & Boats",
                "strong": (
                    "time and work", "pipes and cisterns", "speed and distance",
                    "downstream", "upstream", "km/hr", "m/s",
                    "कार्य और समय", "चाल और दूरी", "रेलगाड़ी", "नाव",
                ),
                "weak": ("complete a work", "hours to fill", "relative speed"),
            },
            {
                "topic_code": "number_system_probability",
                "topic_en": "Number System & Probability",
                "topic_hi": "संख्या पद्धति एवं प्रायिकता",
                "subtopic": "Divisibility, LCM/HCF & Combinatorics",
                "strong": (
                    "number system", "divisible", "remainder", "hcf", "lcm",
                    "prime number", "probability", "permutation", "combination",
                    "संख्या पद्धति", "अभाज्य संख्या", "प्रायिकता", "शेषफल",
                ),
                "weak": ("dice", "coin tossed", "even number", "odd number"),
            },
        ],
    },
    {
        "subject_code": "physics",
        "subject_en": "Physics",
        "subject_hi": "भौतिक विज्ञान",
        "subject_cues": (
            "physics", "भौतिक विज्ञान", "भौतिक", "si unit", "joule", "newton",
            "watt", "dioptre", "velocity", "acceleration", "thermodynamics",
        ),
        "topics": [
            {
                "topic_code": "electricity_magnetism",
                "topic_en": "Electricity & Magnetism",
                "topic_hi": "विद्युत एवं चुंबकत्व",
                "subtopic": "Circuits, Resistance & Electric Power",
                "strong": (
                    "ohm law", "ohm's law", "electrical resistance", "electric power",
                    "resistivity", "ampere", "volt", "watt", "kilowatt",
                    "magnetic field", "galvanometer", "विद्युत धारा", "प्रतिरोध", "ओम",
                ),
                "weak": ("resistance", "voltage", "current", "circuit", "magnet", "विद्युत"),
            },
            {
                "topic_code": "optics_waves",
                "topic_en": "Optics & Waves",
                "topic_hi": "प्रकाशिकी एवं तरंगें",
                "subtopic": "Mirrors, Lenses, Refraction & Sound",
                "strong": (
                    "optics", "convex lens", "concave mirror", "refraction",
                    "diffraction", "focal length", "dioptre", "wavelength",
                    "frequency", "decibel", "प्रकाश", "लेंस", "दर्पण", "अपवर्तन", "ध्वनि",
                ),
                "weak": ("lens", "mirror", "prism", "rainbow", "sound wave"),
            },
            {
                "topic_code": "mechanics",
                "topic_en": "Mechanics & Units",
                "topic_hi": "यांत्रिकी एवं मात्रक",
                "subtopic": "Motion, Force, Work, Energy & Gravitation",
                "strong": (
                    "newton", "gravitation", "gravity", "momentum", "kinetic energy",
                    "potential energy", "acceleration", "si unit", "archimedes",
                    "गुरुत्वाकर्षण", "त्वरण", "संवेग", "गति के नियम", "मात्रक",
                ),
                "weak": ("force", "mass", "velocity", "friction", "pressure", "बल", "वेग"),
            },
            {
                "topic_code": "thermodynamics",
                "topic_en": "Heat & Thermodynamics",
                "topic_hi": "ऊष्मा एवं ऊष्मागतिकी",
                "subtopic": "Temperature Scales & Thermal Transfer",
                "strong": (
                    "thermodynamics", "specific heat", "latent heat", "kelvin",
                    "celsius", "fahrenheit", "conduction", "convection",
                    "ऊष्मा", "तापमान", "गुप्त ऊष्मा",
                ),
                "weak": ("boiling point", "melting point", "thermal"),
            },
        ],
    },
    {
        "subject_code": "chemistry",
        "subject_en": "Chemistry",
        "subject_hi": "रसायन विज्ञान",
        "subject_cues": ("chemistry", "रसायन विज्ञान", "रसायन", "chemical", "molecule", "atom"),
        "topics": [
            {
                "topic_code": "acids_bases_salts",
                "topic_en": "Acids, Bases & Salts",
                "topic_hi": "अम्ल, क्षार एवं लवण",
                "subtopic": "pH Scale & Everyday Chemicals",
                "strong": (
                    "ph value", "ph scale", "hydrochloric acid", "sulphuric acid",
                    "baking soda", "bleaching powder", "अम्ल", "क्षार", "लवण", "विरंजक चूर्ण",
                ),
                "weak": ("acid", "alkali", "litmus", "neutralization"),
            },
            {
                "topic_code": "elements_reactions",
                "topic_en": "Elements, Periodic Table & Reactions",
                "topic_hi": "तत्व, आवर्त सारणी एवं अभिक्रियाएँ",
                "subtopic": "Atomic Structure, Metals & Gases",
                "strong": (
                    "periodic table", "atomic number", "isotope", "isobar",
                    "oxidation", "reduction", "valency", "noble gas",
                    "आवर्त सारणी", "परमाणु क्रमांक", "समस्थानिक", "ऑक्सीकरण", "तत्व",
                ),
                "weak": ("molecule", "alloy", "rusting", "catalyst", "nitrogen", "oxygen"),
            },
        ],
    },
    {
        "subject_code": "biology",
        "subject_en": "Biology",
        "subject_hi": "जीव विज्ञान",
        "subject_cues": ("biology", "जीव विज्ञान", "botany", "zoology", "physiology"),
        "topics": [
            {
                "topic_code": "human_physiology_diseases",
                "topic_en": "Human Physiology & Diseases",
                "topic_hi": "मानव शरीर क्रिया एवं रोग",
                "subtopic": "Vitamins, Blood, Organs & Pathogens",
                "strong": (
                    "hemoglobin", "blood group", "red blood cell", "white blood cell",
                    "vitamin", "insulin", "endocrine", "deficiency disease",
                    "पाचन तंत्र", "रक्त समूह", "विटामिन", "हीमोग्लोबिन", "हार्मोन",
                ),
                "weak": ("heart", "kidney", "liver", "neuron", "virus", "bacteria"),
            },
            {
                "topic_code": "cell_biology_genetics",
                "topic_en": "Cell Biology, Genetics & Botany",
                "topic_hi": "कोशिका विज्ञान, आनुवंशिकी एवं वनस्पति विज्ञान",
                "subtopic": "Organelles, DNA & Photosynthesis",
                "strong": (
                    "mitochondria", "ribosome", "chloroplast", "cell wall",
                    "chromosome", "photosynthesis", "mendel", "xylem", "phloem",
                    "माइटोकॉन्ड्रिया", "कोशिका भित्ति", "प्रकाश संश्लेषण", "गुणसूत्र", "कोशिका",
                ),
                "weak": ("nucleus", "dna", "rna", "plant tissue"),
            },
        ],
    },
    {
        "subject_code": "polity",
        "subject_en": "Indian Polity",
        "subject_hi": "भारतीय राजव्यवस्था",
        "subject_cues": ("polity", "indian polity", "राजव्यवस्था", "संविधान", "constitution"),
        "topics": [
            {
                "topic_code": "constitution_rights",
                "topic_en": "Constitution & Fundamental Rights",
                "topic_hi": "संविधान एवं मौलिक अधिकार",
                "subtopic": "Preamble, Articles, DPSP & Amendments",
                "strong": (
                    "constitution", "fundamental right", "directive principles",
                    "constitutional amendment", "preamble", "article",
                    "separation of power", "writ", "संविधान", "अनुच्छेद", "मौलिक अधिकार",
                    "नीति निर्देशक", "प्रस्तावना", "संशोधन",
                ),
                "weak": ("habeas corpus", "citizenship", "fundamental duties", "नागरिकता"),
            },
            {
                "topic_code": "parliament_governance",
                "topic_en": "Parliament, Executive & Local Governance",
                "topic_hi": "संसद, कार्यपालिका एवं स्थानीय स्वशासन",
                "subtopic": "Rajya Sabha, Lok Sabha, Governor & Panchayati Raj",
                "strong": (
                    "parliament", "rajya sabha", "lok sabha", "panchayati raj",
                    "panchayat", "vidhan sabha", "chief minister", "ordinance",
                    "संसद", "राज्य सभा", "लोक सभा", "विधान सभा", "पंचायती राज", "मुख्यमंत्री", "राज्यपाल",
                ),
                "weak": ("governor", "president", "speaker", "election commission", "supreme court"),
            },
        ],
    },
    {
        "subject_code": "geography",
        "subject_en": "Geography",
        "subject_hi": "भूगोल",
        "subject_cues": ("geography", "भूगोल", "topography", "census", "जनगणना"),
        "topics": [
            {
                "topic_code": "indian_physical_geography",
                "topic_en": "Physical & Indian Geography",
                "topic_hi": "भौतिक एवं भारतीय भूगोल",
                "subtopic": "Rivers, Tropic of Cancer, National Parks & Climate",
                "strong": (
                    "tropic of cancer", "कर्क रेखा", "tributary", "national park",
                    "biosphere reserve", "tiger reserve", "monsoon", "himalaya",
                    "river", "soil", "equator", "latitude", "longitude",
                    "नदी", "पर्वत", "राष्ट्रीय उद्यान", "बाघ अभयारण्य", "मानसून", "जलवायु",
                ),
                "weak": ("plateau", "waterfall", "dam", "mineral", "पठार", "बांध", "खनिज"),
            },
            {
                "topic_code": "demographics_agriculture",
                "topic_en": "Demographics, Census & Agriculture",
                "topic_hi": "जनगणना, जनसांख्यिकी एवं कृषि",
                "subtopic": "Census Literacy, Density & Research Centres",
                "strong": (
                    "census", "literacy rate", "sex ratio", "population density",
                    "research centre", "research institute", "agricultural",
                    "जनगणना", "साक्षरता", "लिंगानुपात", "जनसंख्या", "अनुसंधान केंद्र", "कृषि",
                ),
                "weak": ("crop", "irrigation", "kharif", "rabi", "सिंचाई", "फसल"),
            },
        ],
    },
    {
        "subject_code": "history_culture",
        "subject_en": "History & Culture",
        "subject_hi": "इतिहास एवं संस्कृति",
        "subject_cues": ("history", "culture", "heritage", "इतिहास", "संस्कृति", "साहित्य"),
        "topics": [
            {
                "topic_code": "medieval_ancient_history",
                "topic_en": "Ancient & Medieval History",
                "topic_hi": "प्राचीन एवं मध्यकालीन इतिहास",
                "subtopic": "Dynasties, Monuments & Classical Literature",
                "strong": (
                    "indus valley", "harappa", "maurya", "gupta dynasty", "mughal",
                    "sultanate", "medieval", "dynasty", "inscriptions",
                    "हड़प्पा", "मौर्य", "मुगल", "मध्यकालीन", "वंश", "अभिलेख", "साहित्यकार",
                ),
                "weak": ("emperor", "battle of", "king", "शासक", "युद्ध"),
            },
            {
                "topic_code": "modern_history",
                "topic_en": "Modern History & Freedom Struggle",
                "topic_hi": "आधुनिक इतिहास एवं स्वतंत्रता संग्राम",
                "subtopic": "1857 Revolt, Movements & Reformers",
                "strong": (
                    "revolt of 1857", "freedom struggle", "non-cooperation",
                    "civil disobedience", "quit india", "gandhi", "satyagraha",
                    "स्वतंत्रता संग्राम", "सत्याग्रह", "असहयोग", "क्रांतिकारी", "1857",
                ),
                "weak": ("congress session", "viceroy", "independence", "आजादी"),
            },
            {
                "topic_code": "art_folk_culture",
                "topic_en": "Folk Art, Tribes & Cultural Heritage",
                "topic_hi": "लोक कला, जनजातियाँ एवं सांस्कृतिक विरासत",
                "subtopic": "Folk Dances, Tribes, Temples & Festivals",
                "strong": (
                    "folk dance", "tribe", "tribal", "temple architecture", "festival",
                    "नृत्य", "लोक नृत्य", "जनजाति", "आदिवासी संस्कृति", "मंदिर", "उत्सव", "मेला",
                ),
                "weak": ("dance", "craft", "gharanas", "शिल्प", "कला"),
            },
        ],
    },
    {
        "subject_code": "economy",
        "subject_en": "Economy",
        "subject_hi": "अर्थव्यवस्था",
        "subject_cues": ("economy", "economics", "अर्थव्यवस्था", "बजट", "योजना"),
        "topics": [
            {
                "topic_code": "welfare_schemes",
                "topic_en": "Government Schemes & Public Welfare",
                "topic_hi": "सरकारी योजनाएँ एवं जनकल्याण कार्यक्रम",
                "subtopic": "Central/State Schemes, Missions & Elimination Drives",
                "strong": (
                    "yojana", "scheme", "elimination programme", "mission",
                    "ladli behna", "pm shree", "योजना", "कार्यक्रम", "उन्मूलन",
                    "अभियान", "मिशन", "लाडली बहना", "पीएम श्री", "आवंटित",
                ),
                "weak": ("beneficiary", "launched", "welfare", "विकास खण्ड", "योजनांतर्गत"),
            },
            {
                "topic_code": "budget_macro_banking",
                "topic_en": "Budget, Banking & Macroeconomy",
                "topic_hi": "बजट, बैंकिंग एवं समष्टि अर्थशास्त्र",
                "subtopic": "Fiscal Policy, RBI, GDP & Inflation",
                "strong": (
                    "budget", "gdp", "inflation", "fiscal deficit", "rbi",
                    "repo rate", "monetary policy", "niti aayog", "gst",
                    "बजट", "जीडीपी", "मुद्रास्फीति", "राजकोषीय", "रिज़र्व बैंक", "मौद्रिक नीति",
                ),
                "weak": ("tax", "allocation", "crore", "कर", "राशि"),
            },
        ],
    },
    {
        "subject_code": "general_knowledge",
        "subject_en": "General Knowledge",
        "subject_hi": "सामान्य ज्ञान",
        "subject_cues": ("general knowledge", "gk", "current affairs", "सामान्य ज्ञान", "करंट अफेयर्स"),
        "topics": [
            {
                "topic_code": "sports_personalities",
                "topic_en": "Sports, Personalities & State GK",
                "topic_hi": "खेल, व्यक्तित्व एवं राज्य सामान्य ज्ञान",
                "subtopic": "Cricket, Hockey, State Firsts & Records",
                "strong": (
                    "hockey", "cricket", "olympic", "century", "captain",
                    "arjuna award", "dronacharya", "हॉकी", "क्रिकेट", "शतक",
                    "कप्तान", "खिलाड़ी", "प्रथम मुख्यमंत्री", "राष्ट्रीय पुरस्कार",
                ),
                "weak": ("stadium", "trophy", "medal", "madhya pradesh", "मध्यप्रदेश", "मध्य प्रदेश"),
            },
            {
                "topic_code": "books_awards_current",
                "topic_en": "Books, Awards & Current Affairs",
                "topic_hi": "पुस्तकें, पुरस्कार एवं समसामयिकी",
                "subtopic": "Publications, Honours & Summits",
                "strong": (
                    "book", "authored", "released", "nobel prize", "padma",
                    "sahitya akademi", "पुस्तक", "विमोचन", "लेखक", "पुरस्कार", "सम्मान",
                ),
                "weak": ("summit", "index", "report", "शिखर सम्मेलन"),
            },
        ],
    },
    {
        "subject_code": "reasoning",
        "subject_en": "Reasoning",
        "subject_hi": "तर्कशक्ति",
        "subject_cues": ("reasoning", "mental ability", "तर्कशक्ति", "मानसिक योग्यता"),
        "topics": [
            {
                "topic_code": "logical_analytical",
                "topic_en": "Logical & Analytical Reasoning",
                "topic_hi": "तार्किक एवं विश्लेषणात्मक तर्कशक्ति",
                "subtopic": "Syllogism, Coding-Decoding & Series",
                "strong": (
                    "syllogism", "statement and conclusion", "assertion and reason",
                    "coding-decoding", "blood relation", "mirror image", "missing number",
                    "कथन और निष्कर्ष", "कथन", "निष्कर्ष", "कूट भाषा", "दर्पण प्रतिबिंब",
                ),
                "weak": ("analogy", "venn diagram", "odd one out", "series"),
            },
        ],
    },
    {
        "subject_code": "hindi",
        "subject_en": "Hindi Language",
        "subject_hi": "हिंदी भाषा",
        "subject_cues": ("सामान्य हिंदी", "हिंदी व्याकरण", "hindi grammar"),
        "topics": [
            {
                "topic_code": "hindi_vyakaran",
                "topic_en": "Hindi Grammar & Literature",
                "topic_hi": "हिंदी व्याकरण एवं साहित्य",
                "subtopic": "संधि, समास, विलोम, मुहावरे",
                "strong": ("संधि", "समास", "विलोम", "पर्यायवाची", "मुहावरा", "लोकोक्ति", "अलंकार", "तत्सम", "तद्भव"),
                "weak": ("रस", "छंद", "उपसर्ग", "प्रत्यय", "वाक्यांश"),
            },
        ],
    },
    {
        "subject_code": "english",
        "subject_en": "English Language",
        "subject_hi": "अंग्रेजी भाषा",
        "subject_cues": ("english grammar", "english language", "comprehension passage"),
        "topics": [
            {
                "topic_code": "english_grammar_vocab",
                "topic_en": "English Grammar & Vocabulary",
                "topic_hi": "अंग्रेजी व्याकरण एवं शब्दावली",
                "subtopic": "Synonyms, Antonyms, Idioms & Error Spotting",
                "strong": (
                    "synonym", "antonym", "idiom and phrase", "incorrectly spelt",
                    "grammatically correct", "active voice", "passive voice", "indirect speech",
                ),
                "weak": ("preposition", "correct spelling", "one word substitute", "fill in the blank"),
            },
        ],
    },
]


def _normalize_text(text: str | None) -> str:
    if not text:
        return ""
    return text.translate(_DEVANAGARI_DIGITS).strip()


def _filter_readable_unicode(text: str) -> tuple[str, bool]:
    """Reject corrupted legacy-font ASCII garbage while keeping readable Unicode Hindi/English."""
    cleaned = _normalize_text(text)
    if not cleaned:
        return "", False
    kept_lines: list[str] = []
    skipped_legacy = 0
    for line in cleaned.splitlines():
        s = line.strip()
        if not s:
            continue
        diag = detect_legacy_hindi_encoding(s, [])
        # Drop line ONLY if strongly corrupted legacy ASCII with almost zero Devanagari
        if diag["is_legacy_hindi_suspected"] and diag["devanagari_chars"] < 4 and diag["legacy_signature_hits"] >= 2:
            skipped_legacy += 1
            continue
        kept_lines.append(s)
    result = "\n".join(kept_lines).strip()
    return result, (skipped_legacy > 0)


def _has_sufficient_content(text: str) -> bool:
    tokens = re.findall(r"[A-Za-z0-9\u0900-\u097F]+", text)
    if len(tokens) < 2:
        return False
    meaningful_chars = sum(len(tok) for tok in tokens)
    return meaningful_chars >= 8


def _cue_present(haystack: str, cue: str) -> bool:
    if not haystack or not cue:
        return False
    cue_l = cue.lower().strip()
    if not cue_l:
        return False
    # Check if purely ASCII words -> enforce word boundaries cleanly
    if re.fullmatch(r"[a-z0-9\s./'-]+", cue_l):
        escaped = re.escape(cue_l)
        if re.match(r"^[a-z0-9]", cue_l):
            escaped = r"(?<![a-z0-9])" + escaped
        if re.search(r"[a-z0-9]$", cue_l):
            escaped = escaped + r"(?![a-z0-9])"
        return bool(re.search(escaped, haystack))
    # Devanagari or mixed token
    if len(cue_l) <= 3:
        escaped = re.escape(cue_l)
        return bool(re.search(r"(?:^|[\s,.;:?!()\[\]'\"""'/-])" + escaped + r"(?:$|[\s,.;:?!()\[\]'\"""'/-])", haystack))
    return cue_l in haystack


def _apply_disambiguation(q_lower: str) -> dict[str, float]:
    """Resolve polysemous competitive-exam terms using sentence context before subject selection."""
    adjustments: dict[str, float] = {}

    if "power" in q_lower or "शक्ति" in q_lower:
        if any(_cue_present(q_lower, k) for k in ("watt", "volt", "ampere", "ohm", "lens", "dioptre", "horse power", "electrical", "विद्युत", "वाट")):
            adjustments["physics"] = adjustments.get("physics", 0.0) + 5.0
        if any(_cue_present(q_lower, k) for k in ("separation of power", "executive", "legislative", "ordinance", "veto", "parliament", "governor", "president", "constitutional", "संविधान", "संसद", "राज्यपाल", "राष्ट्रपति")):
            adjustments["polity"] = adjustments.get("polity", 0.0) + 5.0
        if any(_cue_present(q_lower, k) for k in ("raised to", "to the power", "exponent", "power of", "^", "घातांक")):
            adjustments["mathematics"] = adjustments.get("mathematics", 0.0) + 5.0
        if any(_cue_present(q_lower, k) for k in ("thermal power", "power plant", "megawatt", "purchasing power", "क्रय शक्ति")):
            adjustments["economy"] = adjustments.get("economy", 0.0) + 4.0

    # Welfare schemes referencing medical diseases ("sickle cell", "tb", "malaria") belong to Schemes/Economy
    if any(_cue_present(q_lower, k) for k in ("सरकार", "योजना", "कार्यक्रम", "मिशन", "उन्मूलन", "विकास खण्ड", "scheme", "mission", "yojana", "programme", "campaign")):
        adjustments["economy"] = adjustments.get("economy", 0.0) + 5.0
        adjustments["biology"] = adjustments.get("biology", 0.0) - 3.5

    # River banks vs financial banks
    if "bank" in q_lower or "बैंक" in q_lower:
        if any(_cue_present(q_lower, k) for k in ("river", "tributary", "situated", "नदी", "किनारे", "तट")):
            adjustments["geography"] = adjustments.get("geography", 0.0) + 4.5
            adjustments["economy"] = adjustments.get("economy", 0.0) - 2.0
        elif any(_cue_present(q_lower, k) for k in ("rbi", "repo", "monetary", "credit", "loan", "रिज़र्व बैंक", "ब्याज")):
            adjustments["economy"] = adjustments.get("economy", 0.0) + 4.5

    # Percentage in census/literacy vs arithmetic calculations
    if "%" in q_lower or "percent" in q_lower or "प्रतिशत" in q_lower:
        if any(_cue_present(q_lower, k) for k in ("जनगणना", "साक्षरता", "census", "literacy", "population", "sex ratio", "forest cover")):
            adjustments["geography"] = adjustments.get("geography", 0.0) + 4.5
            adjustments["mathematics"] = adjustments.get("mathematics", 0.0) - 2.5
        elif any(_cue_present(q_lower, k) for k in ("profit", "loss", "rs.", "save", "equal to", "find", "of", "लाभ", "हानि", "रुपये", "बचत")):
            adjustments["mathematics"] = adjustments.get("mathematics", 0.0) + 4.0

    return adjustments


def _infer_difficulty(question_text: str, question_type: str, has_passage: bool) -> str:
    if has_passage or question_type in {"passage_mcq", "assertion_reason"}:
        return "hard"
    word_count = len(question_text.split())
    if word_count >= 35 or re.search(r"\bmatch\b|\bconsider the following\b|सुमेलित|निम्नलिखित कथनों", question_text, re.IGNORECASE):
        return "medium"
    if word_count >= 5:
        return "easy"
    return "unknown"


def classify_question_topic(
    *,
    question_id: str | uuid.UUID | None,
    question_text: str,
    options_text: str = "",
    section_name: str | None = None,
    subject_name: str | None = None,
    paper_title: str | None = None,
    question_type: str = "mcq",
    has_passage: bool = False,
) -> dict[str, Any]:
    """Two-stage deterministic classifier:
    1) Validate text quality (reject missing/fragmented/corrupted legacy garbage cleanly).
    2) Detect Subject first with word-boundary cues & polysemy disambiguation.
    3) Detect Topic & Subtopic strictly inside the winning Subject.
    Never stamps `review_status = 'verified'` automatically; emits `needs_review` or `unclassified`.
    """
    qid_str = str(question_id) if question_id is not None else ""
    clean_q, dropped_legacy = _filter_readable_unicode(question_text)
    clean_opts, _ = _filter_readable_unicode(options_text)

    if not _has_sufficient_content(clean_q):
        return {
            "subject": None,
            "subject_hi": None,
            "subject_code": None,
            "topic": None,
            "topic_hi": None,
            "topic_code": None,
            "subtopic": None,
            "difficulty": "unknown",
            "source_question_id": qid_str,
            "confidence": 0.0,
            "method": "unavailable",
            "classification_source": "corrupted_legacy_text" if dropped_legacy else "insufficient_text",
            "review_status": "unclassified",
        }

    q_lower = clean_q.lower()
    opts_lower = clean_opts.lower()
    sec_lower = _normalize_text(" ".join(p for p in (section_name, subject_name) if p)).lower()
    title_lower = _normalize_text(paper_title or "").lower()

    difficulty = _infer_difficulty(clean_q, question_type, has_passage)
    disambig = _apply_disambiguation(q_lower)

    # Stage 1: Subject Scoring
    subject_scores: list[dict[str, Any]] = []
    for subj in _SUBJECT_TAXONOMY:
        s_code = subj["subject_code"]
        s_score = float(disambig.get(s_code, 0.0))
        q_hits = 0
        opt_hits = 0
        sec_hits = 0
        title_hits = 0

        for cue in subj["subject_cues"]:
            if _cue_present(q_lower, cue):
                s_score += 2.5
                q_hits += 1
            if _cue_present(opts_lower, cue):
                s_score += 0.8
                opt_hits += 1
            if _cue_present(sec_lower, cue):
                s_score += 4.0
                sec_hits += 1
            if _cue_present(title_lower, cue):
                s_score += 1.0
                title_hits += 1

        topic_results: list[dict[str, Any]] = []
        for topic in subj["topics"]:
            t_score = 0.0
            t_q_strong = 0
            t_q_weak = 0
            t_opt_hits = 0
            t_sec_hits = 0
            t_title_hits = 0

            for cue in topic["strong"]:
                if _cue_present(q_lower, cue):
                    t_score += 3.0
                    t_q_strong += 1
                if _cue_present(opts_lower, cue):
                    t_score += 1.0
                    t_opt_hits += 1
                if _cue_present(sec_lower, cue):
                    t_score += 4.5
                    t_sec_hits += 1
                if _cue_present(title_lower, cue):
                    t_score += 1.0
                    t_title_hits += 1

            for cue in topic["weak"]:
                if _cue_present(q_lower, cue):
                    t_score += 1.5
                    t_q_weak += 1
                if _cue_present(opts_lower, cue):
                    t_score += 0.5
                    t_opt_hits += 1
                if _cue_present(sec_lower, cue):
                    t_score += 2.0
                    t_sec_hits += 1

            topic_results.append(
                {
                    "topic": topic,
                    "t_score": t_score,
                    "q_hits": t_q_strong + t_q_weak,
                    "q_strong": t_q_strong,
                    "opt_hits": t_opt_hits,
                    "sec_hits": t_sec_hits,
                    "title_hits": t_title_hits,
                }
            )

        topic_results.sort(key=lambda r: r["t_score"], reverse=True)
        best_topic_res = topic_results[0]
        total_subj_score = s_score + best_topic_res["t_score"]
        content_signal = (
            q_hits
            + opt_hits
            + best_topic_res["q_hits"]
            + best_topic_res["opt_hits"]
            + max(0.0, float(disambig.get(s_code, 0.0)))
        )

        subject_scores.append(
            {
                "subj": subj,
                "score": total_subj_score,
                "best_topic": best_topic_res,
                "content_signal": content_signal,
                "sec_hits": sec_hits + best_topic_res["sec_hits"],
                "title_hits": title_hits + best_topic_res["title_hits"],
            }
        )

    subject_scores.sort(key=lambda s: s["score"], reverse=True)
    top = subject_scores[0]
    runner_up = subject_scores[1] if len(subject_scores) > 1 else None
    margin = top["score"] - (runner_up["score"] if runner_up else 0.0)

    # Require actual content/section evidence; never assign purely from PDF filename when content has 0 signal
    if top["score"] < 2.0 or (top["content_signal"] == 0 and top["sec_hits"] == 0):
        explicit_sec = _normalize_text(subject_name or section_name or "")
        if explicit_sec and len(explicit_sec) >= 3:
            code_slug = _slug_code(explicit_sec, "sec")
            return {
                "subject": explicit_sec[:160],
                "subject_hi": None,
                "subject_code": code_slug,
                "topic": explicit_sec[:160],
                "topic_hi": None,
                "topic_code": code_slug,
                "subtopic": None,
                "difficulty": difficulty,
                "source_question_id": qid_str,
                "confidence": 0.55,
                "method": "section_metadata",
                "classification_source": "section_metadata",
                "review_status": "needs_review",
            }
        return {
            "subject": None,
            "subject_hi": None,
            "subject_code": None,
            "topic": None,
            "topic_hi": None,
            "topic_code": None,
            "subtopic": None,
            "difficulty": difficulty,
            "source_question_id": qid_str,
            "confidence": 0.0,
            "method": "unavailable",
            "classification_source": "insufficient_evidence",
            "review_status": "unclassified",
        }

    subj = top["subj"]
    topic_res = top["best_topic"]
    topic_obj = topic_res["topic"]

    # Determine classification source & honest evidence-based confidence (always 'needs_review' when automated)
    if top["sec_hits"] > 0 and topic_res["q_hits"] > 0:
        cls_source = "section_metadata"
        method = "section_metadata"
        raw_conf = 0.78 + min(0.14, 0.035 * topic_res["q_strong"] + 0.02 * margin)
    elif topic_res["opt_hits"] > 0 and topic_res["q_hits"] > 0:
        cls_source = "question_and_options"
        method = "rule_based"
        raw_conf = 0.72 + min(0.18, 0.04 * topic_res["q_strong"] + 0.02 * topic_res["opt_hits"] + 0.015 * margin)
    elif topic_res["q_strong"] >= 1 or top["content_signal"] >= 2:
        cls_source = "question_content"
        method = "rule_based"
        raw_conf = 0.66 + min(0.24, 0.05 * topic_res["q_strong"] + 0.02 * margin)
    else:
        cls_source = "section_metadata" if top["sec_hits"] > 0 else "question_content"
        method = "section_metadata" if top["sec_hits"] > 0 else "rule_based"
        raw_conf = 0.56

    # Penalize confidence sharply if two different subjects scored almost equally (genuine ambiguity)
    if runner_up and runner_up["score"] >= 3.0 and margin < 1.5:
        raw_conf = min(raw_conf, 0.54)
        cls_source = f"{cls_source}_ambiguous"

    confidence = round(max(0.35, min(0.92, raw_conf)), 3)

    return {
        "subject": subj["subject_en"],
        "subject_hi": subj["subject_hi"],
        "subject_code": subj["subject_code"],
        "topic": topic_obj["topic_en"],
        "topic_hi": topic_obj["topic_hi"],
        "topic_code": topic_obj["topic_code"],
        "subtopic": topic_obj["subtopic"],
        "difficulty": difficulty,
        "source_question_id": qid_str,
        "confidence": confidence,
        "method": method,
        "classification_source": cls_source,
        "review_status": "needs_review",  # Automatic classification NEVER auto-stamps 'verified'
    }


def _slug_code(raw: str, prefix: str = "topic") -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", (raw or "").strip().lower()).strip("_")
    return cleaned[:58] if cleaned else f"{prefix}_{uuid.uuid4().hex[:8]}"


def sync_verified_question_topic(session: Session, question: Question) -> None:
    """Persist normalized Subject/Topic/QuestionTopic relations ONLY for verified classifications."""
    meta = question.topic_metadata_json or {}
    session.query(QuestionTopic).filter(QuestionTopic.question_id == question.id).delete()

    if meta.get("review_status") != "verified" or not (meta.get("topic") and meta.get("subject")):
        return

    subj_code = _slug_code(meta.get("subject_code") or str(meta["subject"]), "subj")
    subject = session.scalar(select(Subject).where(Subject.code == subj_code))
    if subject is None:
        subject = Subject(
            code=subj_code,
            name_en=str(meta["subject"])[:160],
            name_hi=str(meta.get("subject_hi") or meta["subject"])[:160],
            is_active=True,
        )
        session.add(subject)
        session.flush()

    topic_code = _slug_code(meta.get("topic_code") or str(meta["topic"]), "topic")
    topic = session.scalar(select(Topic).where(Topic.subject_id == subject.id, Topic.code == topic_code))
    if topic is None:
        topic = Topic(
            subject_id=subject.id,
            code=topic_code,
            name_en=str(meta["topic"])[:160],
            name_hi=str(meta.get("topic_hi") or meta["topic"])[:160],
            is_active=True,
        )
        session.add(topic)
        session.flush()

    session.add(QuestionTopic(question_id=question.id, topic_id=topic.id))
