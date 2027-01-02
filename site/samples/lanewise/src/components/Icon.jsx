const PATHS = {
  board: "M4 4h4.5v16H4zM11 4h4.5v10H11zM18 4h2v13h-2z",
  check: "M4 12.5l5 5L20 6.5",
  timeline: "M4 6h9M8 12h11M5 18h7",
  chart: "M5 20v-7M12 20V5M19 20v-10",
  team: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 010 6.5M18 14.5c1.9 1 3 3 3 5.5",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  note: "M4 5h16v11H10l-5 4v-4H4z",
  plus: "M12 5v14M5 12h14",
  left: "M14.5 5l-7 7 7 7",
  right: "M9.5 5l7 7-7 7",
};

export default function Icon({ name, size = 18 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
