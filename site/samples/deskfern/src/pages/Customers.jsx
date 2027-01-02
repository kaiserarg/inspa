import Rail from "../components/Rail.jsx";

const CUSTOMERS = [
  ["Brightwater Hotels", "Group plan", "9 questions this year", "Happy"],
  ["Halden Freight", "Fleet plan", "4 questions this year", "Happy"],
  ["Juniper Schools", "Education", "12 questions this year", "Fine"],
  ["Calder & Finch", "Team plan", "7 questions this year", "Unhappy"],
  ["Ferro Tools", "Team plan", "3 questions this year", "Fine"],
  ["Rowan Energy", "Group plan", "1 question this year", "Happy"],
];

export default function Customers() {
  return (
    <div className="page">
      <Rail />
      <main className="main">
        <h1 className="title">Customers</h1>
        <div className="customers">
          {CUSTOMERS.map(([name, plan, count, mood]) => (
            <section className="customer" key={name}>
              <span className={`mood mood-${mood.toLowerCase()}`}>{mood}</span>
              <h2>{name}</h2>
              <p>{plan}</p>
              <p>{count}</p>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
