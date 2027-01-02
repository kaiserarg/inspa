export const TICKETS = [
  {
    id: 2041,
    from: "Elena Marsh",
    company: "Calder & Finch",
    subject: "We were charged twice in March",
    when: "6 min",
    state: "Urgent",
    messages: [
      [
        "Elena Marsh",
        "10:12",
        "Hello, our card shows two payments of $240 on 3 March. We have one plan for the whole office, so one of them looks wrong. Could you check?",
      ],
      [
        "Sam Okoro",
        "10:16",
        "Hi Elena, thank you for writing. I can see both payments. The second one belongs to a workspace called “Test” that was made the same day.",
      ],
      ["Elena Marsh", "10:18", "Ah, that was a colleague trying things out. Can we close it and get that one back?"],
    ],
  },
  {
    id: 2040,
    from: "Piet Janssen",
    company: "Halden Freight",
    subject: "Invite link has expired",
    when: "21 min",
    state: "Open",
    messages: [
      ["Piet Janssen", "9:57", "Three drivers got an invite last week and it says the link has expired. Can you send new ones, or can I do that myself?"],
    ],
  },
  {
    id: 2037,
    from: "Aiko Tan",
    company: "Brightwater Hotels",
    subject: "Can we see all hotels in one report?",
    when: "1 h",
    state: "Open",
    messages: [["Aiko Tan", "9:20", "We run nine hotels and open nine reports every Monday. Is there a way to have them on one page?"]],
  },
  {
    id: 2034,
    from: "Marcus Webb",
    company: "Ferro Tools",
    subject: "Export stops at 500 rows",
    when: "2 h",
    state: "Waiting",
    messages: [
      ["Marcus Webb", "8:31", "The CSV has 500 rows, and our list has 1,340."],
      ["Sam Okoro", "8:50", "Thanks, Marcus. I asked engineering and will write to you before noon."],
    ],
  },
  {
    id: 2029,
    from: "Ines Duarte",
    company: "Juniper Schools",
    subject: "How do I change the owner?",
    when: "4 h",
    state: "Waiting",
    messages: [["Ines Duarte", "6:44", "Our head of IT left. How do I make myself the owner of the workspace?"]],
  },
];
