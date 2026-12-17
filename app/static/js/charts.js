// Charts on the summary page (Chart.js). The numbers come from the server as JSON.
(function () {
  const holder = document.getElementById("chart-data");
  if (!holder || !window.Chart) return;
  const data = JSON.parse(holder.textContent);

  const INK = "#111111";
  const CHAOS = ["#ff00a8", "#0011ff", "#c6ff00", "#ff5e00", "#7b00ff", "#00ffd5", "#6b3e1f", "#fff200"];

  Chart.defaults.font.family = '"Comic Neue", "Comic Sans MS", sans-serif';
  Chart.defaults.font.weight = "700";
  Chart.defaults.font.size = 13;
  Chart.defaults.color = INK;
  Chart.defaults.borderColor = "rgba(17,17,17,.15)";
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.plugins.legend.labels.boxWidth = 14;

  const money = (v) => (holder.dataset.currency || "$") + Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
  const empty = (values) => !values.length || values.every((v) => !v);

  function showEmpty(canvasId, text) {
    const canvas = document.getElementById(canvasId);
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = text;
    canvas.replaceWith(p);
  }

  // 1. Cumulative spending vs an even budget pace
  new Chart(document.getElementById("paceChart"), {
    type: "line",
    data: {
      labels: data.days,
      datasets: [
        { label: "Spent so far", data: data.cumulative, borderColor: "#ff00a8", backgroundColor: "rgba(255,0,168,.25)",
          fill: true, borderWidth: 4, pointRadius: 0, tension: 0.25 },
        { label: "Budget pace", data: data.pace, borderColor: INK, borderDash: [8, 6], borderWidth: 3, pointRadius: 0 },
      ],
    },
    options: {
      interaction: { mode: "index", intersect: false },
      scales: { y: { ticks: { callback: money } }, x: { title: { display: true, text: "Day of month" } } },
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money(c.parsed.y)}` } } },
    },
  });

  // 2. By category
  if (empty(data.categoryTotals)) {
    showEmpty("categoryChart", "No expenses this month yet.");
  } else {
    new Chart(document.getElementById("categoryChart"), {
      type: "doughnut",
      data: { labels: data.categories,
        datasets: [{ data: data.categoryTotals, backgroundColor: CHAOS, borderColor: INK, borderWidth: 3 }] },
      options: { cutout: "55%", plugins: { legend: { position: "right" },
        tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } } } },
    });
  }

  // 3. Who paid
  new Chart(document.getElementById("memberChart"), {
    type: "bar",
    data: { labels: data.members,
      datasets: [{ label: "Paid", data: data.memberTotals, backgroundColor: data.memberColors, borderColor: INK, borderWidth: 3, borderRadius: 8 }] },
    options: { indexAxis: "y", plugins: { legend: { display: false },
      tooltip: { callbacks: { label: (c) => money(c.parsed.x) } } }, scales: { x: { ticks: { callback: money } } } },
  });

  // 4. Last six months
  new Chart(document.getElementById("historyChart"), {
    type: "bar",
    data: { labels: data.history.map((h) => h.label),
      datasets: [{ label: "Total", data: data.history.map((h) => h.total),
        backgroundColor: data.history.map((_, i) => (i === data.history.length - 1 ? "#ff00a8" : "#0011ff")),
        borderColor: INK, borderWidth: 3, borderRadius: 8 }] },
    options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => money(c.parsed.y) } } },
      scales: { y: { ticks: { callback: money } } } },
  });

  // 5. Chores per person (stacked)
  new Chart(document.getElementById("taskChart"), {
    type: "bar",
    data: { labels: data.taskMembers, datasets: [
      { label: "Open", data: data.taskOpen, backgroundColor: "#fff200", borderColor: INK, borderWidth: 2 },
      { label: "Overdue", data: data.taskOverdue, backgroundColor: "#ff5e00", borderColor: INK, borderWidth: 2 },
      { label: "Done this month", data: data.taskDone, backgroundColor: "#c6ff00", borderColor: INK, borderWidth: 2 },
    ] },
    options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { precision: 0 } } } },
  });
})();
