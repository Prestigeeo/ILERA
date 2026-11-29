export interface TestCatalogItem {
  code: string;
  displayName: string;
  aliases: string[];
  specimen: string;
  defaultUnit: string;
  units: string[];
  category: string;
}

/**
 * Curated synthetic MVP catalog aligned with Prestige's data/reference/terminology_catalog.json.
 */
export const TEST_CATALOG: TestCatalogItem[] = [
  {
    code: "58410-2",
    displayName: "Complete Blood Count (CBC / FBC)",
    aliases: ["Full Blood Count", "FBC", "CBC", "Full Blood Examination"],
    specimen: "whole blood",
    defaultUnit: "g/dL",
    units: ["g/dL", "g/L", "10*9/L"],
    category: "hematology",
  },
  {
    code: "4544-3",
    displayName: "Hematocrit (Packed Cell Volume / PCV)",
    aliases: ["PCV", "HCT", "Packed Cell Volume"],
    specimen: "whole blood",
    defaultUnit: "%",
    units: ["%"],
    category: "hematology",
  },
  {
    code: "1558-6",
    displayName: "Fasting Blood Glucose (FBG / FBS)",
    aliases: ["FBS", "FBG", "Fasting Plasma Glucose"],
    specimen: "serum or plasma",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "mmol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "2345-7",
    displayName: "Random Blood Glucose (RBG / RBS)",
    aliases: ["RBS", "RBG", "Random Plasma Glucose"],
    specimen: "serum or plasma",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "mmol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "4548-4",
    displayName: "Hemoglobin A1c (HbA1c)",
    aliases: ["HbA1c", "Glycated Hemoglobin"],
    specimen: "whole blood",
    defaultUnit: "%",
    units: ["%"],
    category: "clinical_chemistry",
  },
  {
    code: "2160-0",
    displayName: "Serum Creatinine",
    aliases: ["Creatinine (Serum)", "Serum Cr"],
    specimen: "serum or plasma",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "umol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "2161-8",
    displayName: "Urine Creatinine",
    aliases: ["Creatinine (Urine)"],
    specimen: "urine",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "mmol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "24326-1",
    displayName: "Electrolytes, Urea & Creatinine (E/U/Cr)",
    aliases: ["E/U/Cr", "Basic Metabolic Panel", "U&E"],
    specimen: "serum or plasma",
    defaultUnit: "mmol/L",
    units: ["mmol/L", "mg/dL"],
    category: "clinical_chemistry",
  },
  {
    code: "1975-2",
    displayName: "Total Bilirubin",
    aliases: ["T. Bilirubin"],
    specimen: "serum or plasma",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "umol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "1968-7",
    displayName: "Direct Bilirubin",
    aliases: ["Conjugated Bilirubin"],
    specimen: "serum or plasma",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "umol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "51587-4",
    displayName: "Malaria Parasite Microscopy (MP)",
    aliases: ["MP", "MP Test", "Blood Film for Malaria"],
    specimen: "whole blood",
    defaultUnit: "parasites/uL",
    units: ["parasites/uL", "qualitative"],
    category: "microbiology",
  },
  {
    code: "5196-1",
    displayName: "Hepatitis B Surface Antigen (HBsAg)",
    aliases: ["HBsAg", "Hep B Screening"],
    specimen: "serum or plasma",
    defaultUnit: "qualitative",
    units: ["qualitative"],
    category: "immunology",
  },
  {
    code: "24331-1",
    displayName: "Lipid Profile",
    aliases: ["Fasting Lipid Panel"],
    specimen: "serum or plasma",
    defaultUnit: "mg/dL",
    units: ["mg/dL", "mmol/L"],
    category: "clinical_chemistry",
  },
  {
    code: "24356-8",
    displayName: "Urinalysis (Routine)",
    aliases: ["Urine R/E", "Urine Dipstick"],
    specimen: "urine",
    defaultUnit: "qualitative",
    units: ["qualitative"],
    category: "microbiology",
  },
  {
    code: "5902-2",
    displayName: "Prothrombin Time / INR (PT/INR)",
    aliases: ["PT/INR", "Coagulation Profile"],
    specimen: "serum or plasma",
    defaultUnit: "s",
    units: ["s", "INR"],
    category: "hematology",
  },
  {
    code: "AMBIGUOUS-BS",
    displayName: "BS (Ambiguous shorthand — test abstention)",
    aliases: ["BS"],
    specimen: "",
    defaultUnit: "mg/dL",
    units: ["mg/dL"],
    category: "demo_edge_case",
  },
  {
    code: "SIM-UNAVAILABLE",
    displayName: "Simulate Intelligence Unavailable (Demo)",
    aliases: ["Service Unavailable Demo"],
    specimen: "whole blood",
    defaultUnit: "g/dL",
    units: ["g/dL"],
    category: "demo_edge_case",
  },
];

export function findCatalogItem(code: string): TestCatalogItem | undefined {
  return TEST_CATALOG.find((item) => item.code === code);
}
