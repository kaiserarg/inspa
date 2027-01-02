import { NavLink } from "react-router-dom";

export default function Nav() {
  return (
    <header className="nav">
      <span className="brand">Dealfold</span>
      <nav>
        <NavLink to="/">Pipeline</NavLink>
        <NavLink to="/companies">Companies</NavLink>
        <NavLink to="/forecast">Forecast</NavLink>
      </nav>
      <button type="button" className="button">
        New deal
      </button>
    </header>
  );
}
