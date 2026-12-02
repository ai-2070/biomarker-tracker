import { all, any, GENERAL, q, w } from "../lifestyleHelpers";
import type { TopicDef } from "../topics";

const POSTURE = any(
  "posture",
  "postural",
  "forward head posture",
  "head posture",
  "sitting posture",
  "spinal posture",
  "slouching",
  "kyphosis",
  "hyperkyphosis",
  "text neck",
  "cervical lordosis",
);
const POSTURE_T = w("postur", "forward head", "slouch", "kyphos", "lordos", "text neck", "head position", "spinal alignment");
/** Reviews of surgery, one illness or children answer other questions. */
const OTHER_GROUPS =
  /\b(surg\w*|scoliosis|stroke patients|parkinson\w*|cerebral palsy|spinal cord|multiple sclerosis|cancer|anaesthe\w*|anesthe\w*|infants?|neonat\w*|horses?|dogs?|rats?|mice)\b/i;
const SITTING = any("sedentary", "prolonged sitting", "sitting time", "uninterrupted sitting", "breaking up sitting", "sitting");

export const topic: TopicDef = {
  id: "lifestyle-posture",
  kind: "lifestyle",
  lifestyleId: "posture",
  name: "posture",
  terms: [],
  outcomes: [
    {
      id: "neck-pain",
      label: "Neck pain",
      finding: "Neck pain and forward head posture",
      query: all(POSTURE, any("neck pain", "cervical pain", "neck disability")),
      title: [POSTURE_T, w("neck", "cervical")],
      excludeTitle: OTHER_GROUPS,
      question: q(GENERAL, "Forward head or other head and neck posture", "More upright posture", "Neck pain (now or later)"),
    },
    {
      id: "back-pain",
      label: "Low back pain",
      finding: "Low back pain and spine posture",
      query: all(POSTURE, any("low back pain", "lower back pain", "back pain", "lumbar pain")),
      title: [POSTURE_T, w("back pain", "lumbar", "low back")],
      excludeTitle: OTHER_GROUPS,
      question: q(GENERAL, "Sitting, standing or spinal posture (curves, pelvic tilt, slouching)", "Other postures", "Low back pain (now or later)"),
    },
    {
      id: "correction",
      label: "Posture-correction exercise",
      finding: "Posture-correction exercise: posture angles and neck pain",
      query: all(POSTURE, any("exercise", "corrective exercise", "postural correction", "training", "stretching", "strengthening")),
      title: [POSTURE_T, w("exercis", "correct", "training", "stretch", "strength")],
      excludeTitle: OTHER_GROUPS,
      question: q(
        GENERAL,
        "Exercise programmes meant to correct posture",
        "No exercise, usual care or other treatment",
        "Posture angles (head, neck, upper back) and neck pain",
      ),
    },
    {
      id: "workstations",
      label: "Workstations and desks",
      finding: "Ergonomic workstations, sit-stand desks and work-related pain",
      query: all(
        any("ergonomic", "workstation", "sit-stand desk", "standing desk", "sit-stand workstation", "office chair", "computer work"),
        any("pain", "musculoskeletal", "sitting time", "posture"),
      ),
      title: [w("ergonom", "workstation", "sit-stand", "standing desk", "desk", "office", "computer"), w("pain", "musculoskeletal", "sitting", "postur")],
      excludeTitle: OTHER_GROUPS,
      question: q(
        "Office or computer workers",
        "Ergonomic workstation changes or sit-stand desks",
        "Usual workstation",
        "Neck, back or shoulder pain, and sitting time",
      ),
    },
    {
      id: "neck-arteries",
      label: "Neck arteries",
      finding: "Neck arteries: blood flow, narrowing and blockages",
      query: all(
        any("head posture", "neck posture", "cervical lordosis", "head rotation", "head position", "posture", "rotational vertebral artery"),
        any("vertebral artery", "carotid artery", "carotid stenosis", "blood flow", "Doppler", "bow hunter"),
      ),
      title: [
        w("postur", "head", "neck", "cervical", "rotation", "bow hunter", "lordos"),
        w("vertebral arter", "carotid", "blood flow", "Doppler", "hemodynam", "haemodynam"),
      ],
      excludeTitle: /\b(surg\w*|anaesthe\w*|anesthe\w*|intubat\w*|stroke patients|infants?|neonat\w*)\b/i,
      anyDesign: true,
      question: q(
        GENERAL,
        "Everyday head and neck posture (forward head, flattened neck curve, head turning)",
        "Neutral posture",
        "Blood flow in the neck arteries, and narrowing or blockage of them",
      ),
    },
    {
      id: "sitting-vessels",
      label: "Sitting and leg arteries",
      finding: "Long unbroken sitting: leg artery function and blood clots",
      query: all(SITTING, any("flow-mediated dilation", "endothelial function", "vascular function", "venous thromboembolism", "deep vein thrombosis")),
      title: [w("sitting", "sedentary"), w("flow-mediated", "endothel", "vascular", "thrombo", "arter")],
      excludeTitle: /\b(surg\w*|cancer|hospitali\w*|stroke patients|rats?|mice)\b/i,
      question: q(GENERAL, "Long periods of unbroken sitting", "Sitting broken up by standing or walking", "Leg artery function or blood clots in the veins"),
    },
    {
      id: "hyperkyphosis",
      label: "Stooped back in older age",
      finding: "Falls and death in older adults with a stooped upper back (hyperkyphosis)",
      query: all(any("hyperkyphosis", "kyphosis", "thoracic kyphosis", "stooped posture", "kyphotic posture"), any("falls", "mortality", "death", "fracture")),
      title: [w("kyphos", "stoop"), w("fall", "mortal", "death", "fracture", "older", "elderly")],
      excludeTitle: /\b(surg\w*|scoliosis|children|adolescen\w*|congenital|vertebroplasty|kyphoplasty)\b/i,
      anyDesign: true,
      question: q("Older adults", "A stooped upper back (hyperkyphosis)", "Less curved upper back", "Falls or death from any cause"),
    },
    {
      id: "lungs",
      label: "Breathing",
      finding: "Breathing and lung function",
      query: all(POSTURE, any("lung function", "pulmonary function", "respiratory function", "vital capacity", "FEV1", "breathing")),
      title: [POSTURE_T, w("lung", "pulmonary", "respirat", "breath", "vital capacity", "FEV")],
      excludeTitle: OTHER_GROUPS,
      anyDesign: true,
      question: q(
        GENERAL,
        "Forward head, slumped sitting or a curved upper back",
        "More upright posture",
        "Lung function (vital capacity, FEV1) and breathing",
      ),
    },
    {
      id: "mood",
      label: "Mood and power posing",
      finding: "Mood, confidence and hormones (power posing)",
      query: all(
        any("power pose", "power posing", "body posture", "upright posture", "slumped posture", "expansive posture"),
        any("mood", "affect", "confidence", "testosterone", "cortisol", "emotion"),
      ),
      title: [w("power pos", "postur", "upright", "slump", "expansive"), w("mood", "affect", "confiden", "testosterone", "cortisol", "emotion", "feeling")],
      excludeTitle: /\b(surg\w*|stroke patients|parkinson\w*|rats?|mice|robots?)\b/i,
      anyDesign: true,
      question: q(GENERAL, "Upright, expansive or 'power' postures", "Slumped or neutral posture", "Mood, confidence, testosterone or cortisol"),
    },
  ],
};
