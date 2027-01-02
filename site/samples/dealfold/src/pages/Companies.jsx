import { useState } from "react";
import { Link } from "react-router-dom";
import Nav from "../components/Nav.jsx";
import { COMPANIES } from "../data.js";

export default function Companies() {
  const [search, setSearch] = useState("");
  const shown = COMPANIES.filter((company) => company.join(" ").toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="page">
      <Nav />
      <div className="title-row">
        <h1 className="title">Companies</h1>
        <input
          className="search"
          type="search"
          aria-label="Search companies"
          placeholder="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Company</th>
            <th>Field</th>
            <th>City</th>
            <th className="number">People</th>
            <th>Last contact</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(([name, field, city, people, last]) => (
            <tr key={name}>
              <td>
                <Link to="/company">{name}</Link>
              </td>
              <td>{field}</td>
              <td>{city}</td>
              <td className="number">{people.toLocaleString("en-US")}</td>
              <td>{last}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length === 0 && <p>No company matches “{search}”.</p>}
    </div>
  );
}
