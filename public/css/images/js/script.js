/* ============================================
   StudySync — script.js (Part 9)
   Makes the My Tasks page ALIVE:
   1. Search box filters tasks while you type
   2. Subject + Status dropdowns filter tasks
   3. Delete button removes a task (with a popup)
   4. The "Showing X of Y" line updates itself
   ============================================ */

// Say hello in the browser's console (press F12 to see it)
console.log("StudySync brain loaded! 🧠");

// ---------- 1. FIND the things we need ----------
const searchBox     = document.querySelector("#f-search");
const subjectFilter = document.querySelector("#f-subject");
const statusFilter  = document.querySelector("#f-status");
const resultsLine   = document.querySelector(".results-line");

// ---------- 2. THE FILTER BRAIN ----------
function applyFilters() {
  // what the user typed / picked
  const text        = searchBox.value.toLowerCase();       // "usability" etc.
  const subjectPick = subjectFilter.value.slice(0, 5);     // "IT311 — ..." becomes "IT311"
  const statusPick  = statusFilter.value;                  // "Pending" etc.

  let visible = 0; // counter for the results line

  // look at EVERY task card, one by one
  document.querySelectorAll(".task-card").forEach(function (card) {
    const title  = card.querySelector(".task-title").textContent.toLowerCase();
    const desc   = card.querySelector(".task-desc").textContent.toLowerCase();
    const chip   = card.querySelector(".chip").textContent;   // "IT311"
    const status = card.querySelector(".select-sm").value;    // "Pending"

    // the 3 questions each card must answer
    const matchesText    = title.includes(text) || desc.includes(text);
    const matchesSubject = subjectFilter.value === "All subjects" || chip === subjectPick;
    const matchesStatus  = statusPick === "All statuses" || status === statusPick;

    if (matchesText && matchesSubject && matchesStatus) {
      card.style.display = "";      // 👀 show it
      visible++;
    } else {
      card.style.display = "none";  // 🙈 hide it
    }
  });

  // update the little line under the filters
  const total = document.querySelectorAll(".task-card").length;
  resultsLine.textContent = "Showing " + visible + " of " + total + " tasks · live filtered";
}

// ---------- 3. WAIT for the user (events) ----------
searchBox.addEventListener("input", applyFilters);      // every letter typed
subjectFilter.addEventListener("change", applyFilters); // dropdown picked
statusFilter.addEventListener("change", applyFilters);

// ---------- 4. DELETE buttons + strike-through ----------
document.querySelectorAll(".task-card").forEach(function (card) {

  // find the Delete button inside this card and give it a job
  card.querySelectorAll("button").forEach(function (btn) {
    if (btn.textContent.trim() === "Delete") {
      btn.addEventListener("click", function () {
        if (confirm("Delete this task?")) {  // browser popup: OK / Cancel
          card.remove();                     // remove card from the page
          applyFilters();                    // refresh the counter
        }
      });
    }
  });

  // bonus: choosing "Completed" strikes the title through
  const statusSelect = card.querySelector(".select-sm");
  statusSelect.addEventListener("change", function () {
    card.classList.toggle("task-done", statusSelect.value === "Completed");
  });
});
