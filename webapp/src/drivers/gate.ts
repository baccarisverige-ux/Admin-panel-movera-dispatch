import { missingFeatures, requiredFeatures } from "../pricing/newCategories.ts";
export const DRIVER_DOCUMENTS = [
  "terms",
  "virtual_session",
  "driver_license",
  "profile_photo",
  "company_registration",
  "taxi_driver_license",
  "taxi_traffic_permit",
  "tax_settings",
  "bank_statement",
  "vehicle_registration",
  "vehicle_insurance",
] as const;

export type DocId = (typeof DRIVER_DOCUMENTS)[number];
export type DocStatus = "needed" | "rejected" | "expired" | "in_review" | "approved" | "expiring";
export type AccountStatus = "pending" | "active" | "on_hold" | "suspended";

export type Vehicle = {
  year: number;
  seats: number;
  fuel: "petrol" | "diesel" | "electric" | "hybrid";
  /** Any key of the categories catalog (0.18.212: new rows appear without a code change). */
  category: string;
  /** 0.18.212: vehicle features, reviewed like documents (only "approved" counts). */
  features?: Partial<Record<string, string>>;
};

export type Driver = {
  id: string;
  name: string;
  fleet: boolean;
  status: AccountStatus;
  documents: Record<DocId, DocStatus>;
  vehicle: Vehicle;
};

export function blankDocuments(): Record<DocId, DocStatus> {
  return Object.fromEntries(DRIVER_DOCUMENTS.map((id) => [id, "needed"])) as Record<DocId, DocStatus>;
}

export function reviewDocument(driver: Driver, id: DocId, status: DocStatus): Driver {
  return { ...driver, documents: { ...driver.documents, [id]: status } };
}

export function approveRemaining(driver: Driver): Driver {
  const documents = { ...driver.documents };
  for (const id of requiredDocuments(driver)) {
    if (documents[id] !== "approved" && documents[id] !== "expiring") documents[id] = "approved";
  }
  return { ...driver, documents };
}

export function requiredDocuments(driver: Driver): DocId[] {
  return DRIVER_DOCUMENTS.filter((id) => !(driver.fleet && id === "company_registration"));
}

export function activationBlock(driver: Driver): string | null {
  const waiting = requiredDocuments(driver).filter((id) => {
    const status = driver.documents[id];
    return status !== "approved" && status !== "expiring";
  });
  if (waiting.length > 0) return `Still needed: ${waiting.join(", ")}`;
  const vehicle = vehicleBlock(driver.vehicle);
  if (vehicle) return vehicle;
  return null;
}

export function activate(driver: Driver): { driver: Driver; error?: string } {
  const block = activationBlock(driver);
  if (block) return { driver, error: block };
  return { driver: { ...driver, status: "active" } };
}

export function vehicleBlock(vehicle: Vehicle): string | null {
  if (vehicle.category === "electric" && vehicle.fuel !== "electric") return "Electric category requires an electric vehicle.";
  if (vehicle.category === "xl" && vehicle.seats < 6) return "Movera XL requires at least 6 seats.";
  if (vehicle.year < 2015) return "Vehicle is older than the minimum year.";
  // 0.18.212 (Fable I.2/I.3): a category that needs a feature takes only cars with that feature approved, never a fallback.
  const missing = missingFeatures({ requires: requiredFeatures(vehicle.category) }, vehicle);
  if (missing.includes("wheelchair_access")) return "Wheelchair needs an approved ramp or lift.";
  if (missing.length) return `Needs an approved vehicle feature: ${missing.join(", ")}.`;
  return null;
}

export function setAccount(driver: Driver, status: AccountStatus, reason: string): { driver: Driver; error?: string } {
  if (!reason.trim()) return { driver, error: "A reason is required." };
  if (status === "active") return activate(driver);
  return { driver: { ...driver, status } };
}
