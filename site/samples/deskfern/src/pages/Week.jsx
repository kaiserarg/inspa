import Rail from "../components/Rail.jsx";

const DAYS = [
  ["Monday", 64],
  ["Tuesday", 51],
  ["Wednesday", 47],
  ["Thursday", 39],
  ["Friday", 28],
];
const ABOUT = [
  ["Billing", 71],
  ["Signing in", 58],
  ["Reports", 49],
  ["Invites", 33],
  ["Something else", 18],
];

export default function Week() {
  return (
    <div className="page">
      <Rail />
      <main className="main">
        <h1 className="title">This week</h1>
        <div className="week">
          <section className="first-answer">
            <strong>14 min</strong>
            <p>until the first answer, half of last week's time.</p>
          </section>
          <section className="panel">
            <h2>229 questions</h2>
            <div className="days">
              {DAYS.map(([day, count]) => (
                <div key={day}>
                  <b>{count}</b>
                  <i style={{ height: count * 2.4 }} />
                  <span>{day}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="panel panel-wide">
            <h2>What they were about</h2>
            {ABOUT.map(([what, count]) => (
              <div className="about" key={what}>
                <span>{what}</span>
                <i style={{ width: `${count}%` }} />
                <b>{count}</b>
              </div>
            ))}
          </section>
        </div>
      </main>
    </div>
  );
}
