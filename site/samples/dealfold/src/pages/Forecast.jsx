import Nav from "../components/Nav.jsx";

const MONTHS = [
  ["January", 82, 90],
  ["February", 104, 95],
  ["March", 131, 120],
  ["April", 96, 125],
  ["May", 74, 130],
  ["June", 51, 140],
];

export default function Forecast() {
  return (
    <div className="page">
      <Nav />
      <div className="forecast">
        <div>
          <h1 className="title">Forecast</h1>
          <strong className="big">$538k</strong>
          <p className="lede">expected by the end of June, 77% of the goal of $700k.</p>
        </div>
        <section className="months" aria-label="Expected sales against the goal, in thousands">
          {MONTHS.map(([month, sales, goal]) => (
            <div className="month" key={month}>
              <span>{month}</span>
              <div className="month-track">
                <i style={{ width: `${(sales / 150) * 100}%` }} />
                <em style={{ left: `${(goal / 150) * 100}%` }} />
              </div>
              <b>${sales}k</b>
            </div>
          ))}
          <p className="key">
            <em /> The goal for the month
          </p>
        </section>
      </div>
    </div>
  );
}
