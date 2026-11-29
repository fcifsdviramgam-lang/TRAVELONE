import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
} from "docx";
import { formatINR, formatDateIST } from "@/lib/format";
import type { SplitCalculation } from "@/lib/split";

export interface TripDossierInput {
  orgHeader: string;
  orgFooter: string;
  trip: {
    recordCode: string;
    title: string;
    origin: string;
    destination: string;
    startDate: Date;
    endDate: Date;
    mode: string;
    status: string;
    budgetInr: number;
    actualSpendInr: number;
    ownerName: string;
    notes?: string | null;
  };
  legs: {
    legOrder: number;
    mode: string;
    providerName?: string | null;
    bookingRef?: string | null;
    fromLocation?: string | null;
    toLocation?: string | null;
    fareInr: number;
    bookingStatus: string;
  }[];
  expenses: {
    recordCode: string;
    expenseDate: Date;
    category: string;
    vendorName?: string | null;
    paidByName?: string | null;
    amountInr: number;
    approvalStatus: string;
  }[];
  tasks: { title: string; category: string; isDone: boolean }[];
  split: SplitCalculation;
}

function makeCell(text: string, bold = false): TableCell {
  return new TableCell({
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold, size: 20 })],
      }),
    ],
  });
}

export async function generateTripDossierDocx(input: TripDossierInput): Promise<Buffer> {
  const { trip, legs, expenses, tasks, split } = input;

  const legRows = [
    new TableRow({
      tableHeader: true,
      children: [
        makeCell("#", true),
        makeCell("Mode", true),
        makeCell("Provider / PNR", true),
        makeCell("Route", true),
        makeCell("Fare (INR)", true),
        makeCell("Status", true),
      ],
    }),
    ...legs.map(
      (l, idx) =>
        new TableRow({
          children: [
            makeCell(String(idx + 1)),
            makeCell(l.mode.toUpperCase()),
            makeCell(`${l.providerName || "-"}${l.bookingRef ? ` (${l.bookingRef})` : ""}`),
            makeCell(`${l.fromLocation || trip.origin} -> ${l.toLocation || trip.destination}`),
            makeCell(formatINR(l.fareInr)),
            makeCell(l.bookingStatus),
          ],
        })
    ),
  ];

  const expenseRows = [
    new TableRow({
      tableHeader: true,
      children: [
        makeCell("Code", true),
        makeCell("Date", true),
        makeCell("Category", true),
        makeCell("Vendor", true),
        makeCell("Paid By", true),
        makeCell("Amount", true),
        makeCell("Status", true),
      ],
    }),
    ...expenses.map(
      (e) =>
        new TableRow({
          children: [
            makeCell(e.recordCode),
            makeCell(formatDateIST(e.expenseDate)),
            makeCell(e.category),
            makeCell(e.vendorName || "-"),
            makeCell(e.paidByName || trip.ownerName),
            makeCell(formatINR(e.amountInr)),
            makeCell(e.approvalStatus),
          ],
        })
    ),
  ];

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: input.orgHeader, bold: true, size: 28, color: "1D4ED8" })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: `Trip Dossier & Expense Statement • Generated ${formatDateIST(new Date())} (IST)`,
          size: 18,
          color: "64748B",
        }),
      ],
    }),

    new Paragraph({ text: `${trip.title} (${trip.recordCode})`, heading: HeadingLevel.HEADING_1 }),
    new Paragraph({
      spacing: { after: 160 },
      children: [
        new TextRun({ text: `Route: `, bold: true }),
        new TextRun(`${trip.origin} to ${trip.destination}   |   `),
        new TextRun({ text: `Dates: `, bold: true }),
        new TextRun(`${formatDateIST(trip.startDate)} – ${formatDateIST(trip.endDate)}   |   `),
        new TextRun({ text: `Status: `, bold: true }),
        new TextRun(trip.status.toUpperCase()),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({ text: `Traveler Lead: `, bold: true }),
        new TextRun(`${trip.ownerName}   |   `),
        new TextRun({ text: `Budget: `, bold: true }),
        new TextRun(`${formatINR(trip.budgetInr)}   |   `),
        new TextRun({ text: `Logged Spend: `, bold: true }),
        new TextRun(formatINR(trip.actualSpendInr)),
      ],
    }),
  ];

  if (trip.notes) {
    children.push(
      new Paragraph({
        spacing: { after: 200 },
        children: [new TextRun({ text: "Trip Notes: ", bold: true }), new TextRun(trip.notes)],
      })
    );
  }

  children.push(new Paragraph({ text: "1. Door-to-Door Itinerary", heading: HeadingLevel.HEADING_2 }));
  if (legs.length > 0) {
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: legRows }));
  } else {
    children.push(new Paragraph({ text: "No itinerary legs recorded." }));
  }

  children.push(
    new Paragraph({
      text: "2. Itemized Expenses",
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240 },
    })
  );
  if (expenses.length > 0) {
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: expenseRows }));
  } else {
    children.push(new Paragraph({ text: "No expenses recorded." }));
  }

  children.push(
    new Paragraph({
      text: "3. Group Split & Settlement Summary",
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240 },
    })
  );
  children.push(
    new Paragraph({
      text: `Total Group Spend: ${formatINR(split.totalSpendInr)} | Equal Share per Member: ${formatINR(split.perPersonShareInr)}`,
    })
  );
  if (split.settlements.length > 0) {
    for (const s of split.settlements) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          text: `${s.from} pays ${s.to}: ${formatINR(s.amountInr)}`,
        })
      );
    }
  } else {
    children.push(new Paragraph({ text: "All group balances are settled." }));
  }

  if (tasks.length > 0) {
    children.push(
      new Paragraph({
        text: "4. Packing & Prep Checklist",
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240 },
      })
    );
    for (const task of tasks) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          text: `[${task.isDone ? "DONE" : "TODO"}] (${task.category}) ${task.title}`,
        })
      );
    }
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 360 },
      children: [new TextRun({ text: input.orgFooter, size: 16, color: "64748B" })],
    })
  );

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
