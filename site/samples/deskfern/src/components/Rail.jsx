import { NavLink } from "react-router-dom";

const LINKS = [
  ["/", "Inbox", "M4 5h16v14H4zM4 14h5l1.5 2.5h3L15 14h5"],
  ["/customers", "Customers", "M12 11a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-7 8-7s8 3 8 7"],
  ["/week", "Week", "M5 20V10M12 20V4M19 20v-7"],
  ["/articles", "Articles", "M5 4h14v16H5zM9 9h6M9 13h6"],
];

export default function Rail() {
  return (
    <aside className="rail">
      <span className="brand" role="img" aria-label="Deskfern">
        D
      </span>
      {LINKS.map(([to, name, path]) => (
        <NavLink key={to} to={to}>
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d={path} />
          </svg>
          {name}
        </NavLink>
      ))}
    </aside>
  );
}
