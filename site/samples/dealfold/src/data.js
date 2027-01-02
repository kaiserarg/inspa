export const STAGES = ["New", "Talking", "Proposal sent", "Won"];

export const DEALS = [
  { id: 1, company: "Halden Freight", what: "Fleet plan, 40 seats", value: 48000, stage: "New", next: "Call on Tuesday", owner: "Nora Falk" },
  { id: 2, company: "Oakmere Clinics", what: "Starter, 12 seats", value: 9600, stage: "New", next: "Send the price list", owner: "Idris Cole" },
  { id: 3, company: "Brightwater Hotels", what: "Group plan, 9 hotels", value: 72000, stage: "Talking", next: "Demo on 18 March", owner: "Lena Voss" },
  { id: 4, company: "Calder & Finch", what: "Team, 25 seats", value: 21500, stage: "Talking", next: "Waiting for security", owner: "Nora Falk" },
  { id: 5, company: "Minton Foods", what: "Team, 18 seats", value: 15800, stage: "Talking", next: "Meet their buyer", owner: "Idris Cole" },
  { id: 6, company: "Rowan Energy", what: "Group plan, 3 sites", value: 64000, stage: "Proposal sent", next: "Answer due Friday", owner: "Lena Voss" },
  { id: 7, company: "Tarn Architects", what: "Team, 30 seats", value: 26400, stage: "Proposal sent", next: "Contract with legal", owner: "Nora Falk" },
  { id: 8, company: "Juniper Schools", what: "Education, 200 seats", value: 38000, stage: "Won", next: "Starts 1 April", owner: "Idris Cole" },
  { id: 9, company: "Ferro Tools", what: "Team, 22 seats", value: 19200, stage: "Won", next: "Starts 15 March", owner: "Lena Voss" },
];

export const COMPANIES = [
  ["Brightwater Hotels", "Hotels", "Bergen", 640, "Today"],
  ["Halden Freight", "Transport", "Rotterdam", 410, "Today"],
  ["Juniper Schools", "Education", "Leeds", 1200, "Yesterday"],
  ["Rowan Energy", "Energy", "Aberdeen", 320, "Yesterday"],
  ["Calder & Finch", "Law", "Dublin", 85, "9 March"],
  ["Tarn Architects", "Architecture", "Oslo", 64, "6 March"],
  ["Minton Foods", "Food", "Lyon", 230, "4 March"],
  ["Ferro Tools", "Manufacturing", "Turin", 150, "2 March"],
];

export const money = (n) => `$${n.toLocaleString("en-US")}`;
