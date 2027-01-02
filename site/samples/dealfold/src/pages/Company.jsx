import Nav from "../components/Nav.jsx";
import Owner from "../components/Owner.jsx";

const HISTORY = [
  ["12 March", "Lena called Astrid Holm", "They want one bill for all nine hotels and a start before Easter."],
  ["9 March", "Astrid opened the proposal", "Four times, mostly the page about support."],
  ["5 March", "Lena sent the proposal", "Group plan, 9 hotels, two years."],
];

export default function Company() {
  return (
    <div className="page">
      <Nav />
      <div className="company">
        <section className="company-main">
          <h1 className="title">Brightwater Hotels</h1>
          <p className="lede">Nine hotels on the Norwegian coast, run from Bergen.</p>
          <ol className="history">
            {HISTORY.map(([day, what, more]) => (
              <li key={day}>
                <time>{day}</time>
                <div>
                  <b>{what}</b>
                  <p>{more}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <aside className="summary">
          <span>Group plan, 9 hotels</span>
          <strong>$72,000</strong>
          <p>Demo on 18 March at 10:00</p>
          <button type="button" className="button">
            Write to Astrid
          </button>
          <Owner name="Lena Voss" />
        </aside>
      </div>
    </div>
  );
}
