import { NavLink } from "react-router-dom";
import { ME, PEOPLE } from "../data/people.js";
import Avatar from "./Avatar.jsx";
import Icon from "./Icon.jsx";

const LINKS = [
  ["/", "Board", "board"],
  ["/my-tasks", "My tasks", "check"],
  ["/timeline", "Timeline", "timeline"],
  ["/reports", "Reports", "chart"],
  ["/team", "Team", "team"],
  ["/activity", "Activity", "activity"],
];

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <span className="brand">
        <i />
        Lanewise
      </span>
      <nav>
        {LINKS.map(([to, name, icon]) => (
          <NavLink key={to} to={to} end>
            <Icon name={icon} />
            {name}
          </NavLink>
        ))}
      </nav>
      <div className="me">
        <Avatar who={ME} size={32} />
        <span>{PEOPLE[ME].name}</span>
      </div>
    </aside>
  );
}
