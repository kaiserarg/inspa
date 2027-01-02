import { PEOPLE } from "../data/people.js";

export default function Avatar({ who, size = 28 }) {
  const { name, color } = PEOPLE[who];
  return (
    <span className="avatar" title={name} style={{ background: color, width: size, height: size, fontSize: size * 0.4 }}>
      {name
        .split(" ")
        .map((part) => part[0])
        .join("")}
    </span>
  );
}
