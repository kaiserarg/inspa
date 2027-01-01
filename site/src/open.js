// open.html: shows the pull request named after the # and the button that opens it in the app.
// What is after the # stays in the browser: nothing here sends, stores or reports it.
import { appLink, isPhone, parsePull } from "./open-link.js";

const $ = (id) => document.getElementById(id);

function show() {
  const pull = parsePull(location.hash);
  $("open-good").hidden = !pull;
  $("open-bad").hidden = !!pull;
  const phone = isPhone(navigator);
  $("open-app").hidden = !pull || phone;
  $("open-after").hidden = phone;
  $("open-phone").hidden = !phone;
  if (!pull) {
    $("open-app").removeAttribute("href");
    $("open-what").textContent = "";
    return;
  }
  $("open-what").textContent = `${pull.owner}/${pull.repo} #${pull.number}`;
  $("open-app").href = appLink(pull);
}

// "Skip to the page" would otherwise put #main where the pull request is named.
document.querySelector(".skip")?.addEventListener("click", (event) => {
  event.preventDefault();
  const main = $("main");
  main.tabIndex = -1;
  main.focus();
});
addEventListener("hashchange", show);
show();
