export interface StarterTask {
  title: string;
  category: "Documents" | "Packing" | "Booking" | "Pre-Trip";
  priority: "low" | "medium" | "high";
}

export function generatePackingChecklist(mode: string, durationDays: number): StarterTask[] {
  const days = Math.max(1, durationDays);
  const base: StarterTask[] = [
    { title: "Government Photo ID (Aadhaar / Driving License / PAN)", category: "Documents", priority: "high" },
    { title: "Save tickets & hotel voucher PDFs into Travel One Vault", category: "Documents", priority: "high" },
    { title: "Phone charger, power bank & adapter", category: "Packing", priority: "high" },
    { title: `Clothes & essentials for ${days} day(s)`, category: "Packing", priority: "medium" },
    { title: "Personal medicines & basic first-aid kit", category: "Packing", priority: "medium" },
    { title: "Verify UPI & small cash for local autos/tips", category: "Pre-Trip", priority: "medium" },
  ];

  if (mode === "flight") {
    base.push(
      { title: "Complete web check-in 24h before departure & download boarding pass", category: "Booking", priority: "high" },
      { title: "Check cabin (7 kg) & check-in (15 kg) baggage limits", category: "Packing", priority: "medium" },
      { title: "Pre-plan airport cab transfer (Uber/Ola) 2.5h before flight", category: "Pre-Trip", priority: "high" }
    );
  } else if (mode === "train") {
    base.push(
      { title: "Check IRCTC PNR chart status & coach/berth position", category: "Booking", priority: "high" },
      { title: "Carry reusable water bottle & light travel snacks", category: "Packing", priority: "low" },
      { title: "Plan station pickup/drop via Rapido / Ola / Uber", category: "Pre-Trip", priority: "medium" }
    );
  } else if (mode === "bus") {
    base.push(
      { title: "Confirm exact boarding point landmark & bus operator contact", category: "Booking", priority: "high" },
      { title: "Pack neck pillow / light shawl for AC sleeper bus", category: "Packing", priority: "low" }
    );
  } else if (mode === "car") {
    base.push(
      { title: "Check FASTag balance, RC, Insurance & PUC certificate", category: "Documents", priority: "high" },
      { title: "Inspect tire pressure, spare wheel & coolant level", category: "Pre-Trip", priority: "high" }
    );
  }

  return base;
}
