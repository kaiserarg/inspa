const COLORS = { "Nora Falk": "#f9c9a5", "Idris Cole": "#c5d6f7", "Lena Voss": "#f3bfd0" };

export default function Owner({ name }) {
  return (
    <span className="owner">
      <i style={{ background: COLORS[name] }}>
        {name
          .split(" ")
          .map((part) => part[0])
          .join("")}
      </i>
      {name}
    </span>
  );
}
