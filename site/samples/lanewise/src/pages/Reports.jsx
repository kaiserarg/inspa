import Page from "../components/Page.jsx";

const FACTS = [
  ["38", "tasks finished in four weeks", "11 more than the four before"],
  ["4.2 days", "from start to done", "1.1 days faster"],
  ["2", "tasks past their date", "Both are in review"],
];
const WEEKS = [
  ["12 Jan", 5],
  ["19 Jan", 7],
  ["26 Jan", 6],
  ["2 Feb", 9],
  ["9 Feb", 8],
  ["16 Feb", 6],
  ["23 Feb", 11],
  ["2 Mar", 13],
];

export default function Reports() {
  return (
    <Page title="Reports">
      <div className="facts">
        {FACTS.map(([value, what, note]) => (
          <section className="fact" key={what}>
            <strong>{value}</strong>
            <span>{what}</span>
            <small>{note}</small>
          </section>
        ))}
      </div>
      <section className="panel">
        <h2>Tasks finished each week</h2>
        <div className="columns">
          {WEEKS.map(([week, count]) => (
            <div key={week}>
              <b>{count}</b>
              <i style={{ height: count * 19 }} />
              <span>{week}</span>
            </div>
          ))}
        </div>
      </section>
    </Page>
  );
}
