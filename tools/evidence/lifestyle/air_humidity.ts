import { all, any, GENERAL, q, w } from "../lifestyleHelpers";
import type { TopicDef } from "../topics";

const HUMID = any(
  "humidity",
  "relative humidity",
  "absolute humidity",
  "humidification",
  "humidifier",
  "humidifiers",
  "dry air",
  "low humidity",
  "indoor air humidity",
);
const HUMID_T = w("humid", "dry air", "low humidity", "moisture");
/** Hospital ventilation and lab materials answer other questions. */
const NOT_ROOM_AIR =
  /\b(ventilat\w* patients|mechanical ventilation|intubat\w*|anaesthe\w*|anesthe\w*|neonat\w*|incubator\w*|CPAP|food|grain|storage|crops?|soil|plants?)\b/i;

export const topic: TopicDef = {
  id: "lifestyle-air_humidity",
  kind: "lifestyle",
  lifestyleId: "air_humidity",
  name: "air humidity",
  terms: [],
  outcomes: [
    {
      id: "comfort",
      label: "How the air feels",
      finding: "How the air feels and dryness symptoms at work (humidifying indoor air in winter)",
      query: all(HUMID, any("indoor air", "office", "workplace", "comfort", "dryness", "sick building", "perceived air quality")),
      title: [HUMID_T, w("office", "workplace", "indoor", "comfort", "dryness", "symptom", "building")],
      excludeTitle: NOT_ROOM_AIR,
      question: q(GENERAL, "Humidified indoor air in dry or cold seasons", "Dry indoor air (no humidification)", "How the air feels and dryness symptoms"),
    },
    {
      id: "eyes-nose",
      label: "Eyes and nose",
      finding: "Tear film and nasal mucus clearance in very dry air (short laboratory tests)",
      query: all(HUMID, any("tear film", "dry eye", "nasal mucus", "mucociliary clearance", "nasal mucosa", "eye")),
      title: [HUMID_T, w("tear", "dry eye", "ocular", "eye", "nasal", "mucocil", "nose")],
      excludeTitle: NOT_ROOM_AIR,
      anyDesign: true,
      question: q(GENERAL, "Very dry air", "Moderate or humid air", "Tear film stability, dry eye symptoms and nasal mucus clearance"),
    },
    {
      id: "voice",
      label: "Voice",
      finding: "Voice after breathing dry air",
      query: all(HUMID, any("voice", "vocal fold", "phonation", "hoarseness", "vocal")),
      title: [HUMID_T, w("voice", "vocal", "phonat", "hoarse", "laryn")],
      excludeTitle: NOT_ROOM_AIR,
      anyDesign: true,
      question: q(GENERAL, "Breathing dry air", "Breathing humid or room air", "Voice measures, vocal effort and hoarseness"),
    },
    {
      id: "skin",
      label: "Skin and eczema",
      finding: "Dry skin and eczema (atopic dermatitis)",
      query: all(HUMID, any("atopic dermatitis", "eczema", "skin barrier", "transepidermal water loss", "dry skin", "xerosis")),
      title: [HUMID_T, w("dermatit", "eczema", "skin", "epiderm", "xerosis")],
      excludeTitle: NOT_ROOM_AIR,
      anyDesign: true,
      question: q(GENERAL, "Low or high air humidity", "Moderate humidity", "Dry skin, skin barrier and eczema"),
    },
    {
      id: "flu-virus",
      label: "Flu virus in dry air",
      finding: "Flu virus survival and spread in dry air (laboratory and animal studies)",
      query: all(HUMID, any("influenza", "influenza virus", "virus survival", "airborne transmission", "aerosol")),
      title: [HUMID_T, w("influenza", "virus", "viral", "aerosol", "airborne", "transmission")],
      excludeTitle: NOT_ROOM_AIR,
      anyDesign: true,
      question: q(
        "Laboratory, animal and modelling studies of respiratory viruses",
        "Low (relative or absolute) humidity",
        "Higher humidity",
        "Survival and spread of influenza and other respiratory viruses",
      ),
    },
    {
      id: "infections",
      label: "Infections in people",
      finding: "Colds, flu, COVID-19 and sick days in people (humidified rooms and population studies)",
      query: all(HUMID, any("influenza", "common cold", "respiratory infection", "COVID-19", "absenteeism", "sick leave", "respiratory tract infections")),
      title: [HUMID_T, w("influenza", "cold", "infection", "COVID", "SARS", "absen", "sick")],
      excludeTitle: NOT_ROOM_AIR,
      anyDesign: true,
      question: q(GENERAL, "Humidified rooms or higher humidity", "Dry rooms or lower humidity", "Colds, flu, COVID-19 and sick days"),
    },
    {
      id: "damp-asthma",
      label: "Damp, mould and asthma",
      finding: "Asthma and chest infections in damp and mouldy homes",
      query: all(
        any("dampness", "damp", "mould", "mold", "indoor humidity", "dehumidifier", "dust mite"),
        any("asthma", "respiratory infection", "wheeze", "allergy"),
      ),
      title: [w("damp", "mould", "mold", "humid", "dust mite"), w("asthma", "respirat", "wheez", "allerg")],
      excludeTitle: /\b(food|crops?|soil|occupational farm\w*)\b/i,
      anyDesign: true,
      question: q(GENERAL, "Damp or mouldy homes, or high indoor humidity", "Dry, mould-free homes", "Asthma, wheeze and chest infections"),
    },
    {
      id: "humidifier-lung",
      label: "Lung harm from humidifiers",
      finding: "Lung disease linked to humidifiers (disinfectant additives and contaminated humidifiers)",
      query: all(
        any("humidifier", "humidifiers", "humidifier disinfectant"),
        any("lung injury", "lung disease", "pneumonitis", "humidifier lung", "interstitial"),
      ),
      title: [w("humidifier"), w("lung", "pneumonit", "respirat", "injur", "disinfect")],
      excludeTitle: /\b(ventilat\w* patients|mechanical ventilation|CPAP|incubator\w*)\b/i,
      anyDesign: true,
      question: q(GENERAL, "Humidifiers with disinfectant additives or contamination", "No such humidifier use", "Lung injury or lung disease"),
    },
    {
      id: "steam",
      label: "Steam for colds and croup",
      finding: "Heated or humidified air as a treatment for colds and croup (devices and steam, not room humidity)",
      query: all(
        any("heated humidified air", "humidified air", "steam inhalation", "mist", "humidification"),
        any("common cold", "croup", "upper respiratory tract infection"),
      ),
      title: [w("humidif", "steam", "mist", "heated"), w("cold", "croup", "respiratory")],
      excludeTitle: /\b(mechanical ventilation|intubat\w*|neonat\w*|CPAP)\b/i,
      question: q("Children with croup or people with a cold", "Heated humidified air, steam or mist", "No humidified air", "Symptoms and recovery"),
    },
  ],
};
