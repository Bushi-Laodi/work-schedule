const PERIODS = [
  { key: "morning", title: "上午", tone: "morning", icon: "☼" },
  { key: "afternoon", title: "下午", tone: "afternoon", icon: "☼" },
  { key: "evening", title: "晚上", tone: "evening", icon: "☾" }
];

const state = {
  date: "",
  view: "today",
  activeStatsType: "week",
  todayTasks: createEmptyPeriods(),
  tomorrowPlan: createEmptyPeriods(),
  historyFiles: [],
  futurePlans: [],
  futureReminders: []
};

const els = {
  currentDate: document.querySelector("#currentDate"),
  tomorrowDate: document.querySelector("#tomorrowDate"),
  sourceHint: document.querySelector("#sourceHint"),
  todayTasks: document.querySelector("#todayTasks"),
  tomorrowPlanFull: document.querySelector("#tomorrowPlanFull"),
  tomorrowReminders: document.querySelector("#tomorrowReminders"),
  unfinishedReason: document.querySelector("#unfinishedReason"),
  summary: document.querySelector("#summary"),
  saveButton: document.querySelector("#saveButton"),
  saveTomorrowButton: document.querySelector("#saveTomorrowButton"),
  saveMessage: document.querySelector("#saveMessage"),
  saveTomorrowMessage: document.querySelector("#saveTomorrowMessage"),
  historyList: document.querySelector("#historyList"),
  historyContent: document.querySelector("#historyContent"),
  refreshHistory: document.querySelector("#refreshHistory"),
  weekStats: document.querySelector("#weekStats"),
  monthStats: document.querySelector("#monthStats"),
  statsCards: document.querySelector("#statsCards"),
  progressValue: document.querySelector("#progressValue"),
  progressBar: document.querySelector("#progressBar"),
  overviewStats: document.querySelector("#overviewStats"),
  navItems: document.querySelectorAll(".nav-item"),
  views: document.querySelectorAll(".view"),
  futureText: document.querySelector("#futureText"),
  futureTargetDate: document.querySelector("#futureTargetDate"),
  futurePeriod: document.querySelector("#futurePeriod"),
  futureRemindDays: document.querySelector("#futureRemindDays"),
  addFuturePlan: document.querySelector("#addFuturePlan"),
  futurePlanList: document.querySelector("#futurePlanList")
};

function createEmptyPeriods() {
  return { morning: [], afternoon: [], evening: [] };
}

function taskTemplate(text = "") {
  return { text, done: false };
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "请求失败");
  return data;
}

function addDays(dateText, days) {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function weekText(dateText) {
  const names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return names[new Date(`${dateText}T00:00:00`).getDay()];
}

function periodTitle(key) {
  return PERIODS.find((period) => period.key === key)?.title || "上午";
}

function sourceText(source, todayFileExists) {
  if (todayFileExists) return "已读取今天保存过的 Markdown，不会覆盖已有完成状态。";
  if (source === "yesterday") return "今天尚无文件，已从昨天的明日计划生成今日任务。";
  return "今天尚无文件，昨天也没有可继承的明日计划。";
}

function countTasks(periods) {
  const values = PERIODS.map((period) => periods[period.key] || []);
  const total = values.reduce((sum, tasks) => sum + tasks.length, 0);
  const done = values.reduce((sum, tasks) => sum + tasks.filter((task) => task.done).length, 0);
  return { total, done, undone: total - done };
}

function appendTomorrowTask(periodKey, text) {
  const normalized = String(text || "").trim();
  if (!normalized) return false;
  const exists = state.tomorrowPlan[periodKey].some((task) => task.text === normalized);
  if (exists) return false;
  state.tomorrowPlan[periodKey].push(taskTemplate(normalized));
  renderAllTasks();
  return true;
}

function renderTaskGroup(container, groupName, mode) {
  container.innerHTML = "";

  for (const period of PERIODS) {
    const card = document.createElement("section");
    card.className = `period-card ${period.tone}`;

    const head = document.createElement("div");
    head.className = "period-head";
    head.innerHTML = `
      <div class="period-name"><span>${period.icon}</span><strong>${period.title}</strong></div>
    `;

    if (mode === "tomorrow") {
      const addButton = document.createElement("button");
      addButton.type = "button";
      addButton.className = "add-button";
      addButton.textContent = "+ 添加任务";
      addButton.addEventListener("click", () => {
        state[groupName][period.key].push(taskTemplate());
        renderAllTasks();
        const inputs = container.querySelectorAll(`[data-period="${period.key}"] input[type="text"]`);
        inputs[inputs.length - 1]?.focus();
      });
      head.appendChild(addButton);
    }

    const list = document.createElement("div");
    list.className = "task-list";

    state[groupName][period.key].forEach((task, index) => {
      const row = document.createElement("div");
      row.className = `task-row ${mode}-row`;
      row.dataset.period = period.key;

      if (mode === "today") {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = Boolean(task.done);
        checkbox.addEventListener("change", () => {
          task.done = checkbox.checked;
          renderOverview();
        });

        const text = document.createElement("span");
        text.className = "task-text";
        text.textContent = task.text;

        const delay = document.createElement("button");
        delay.type = "button";
        delay.className = "row-action delay";
        delay.textContent = "延到明天";
        delay.addEventListener("click", () => {
          const added = appendTomorrowTask(period.key, task.text);
          delay.textContent = added ? "已延到明天" : "已存在";
        });

        row.append(checkbox, text, delay);
      } else {
        const input = document.createElement("input");
        input.type = "text";
        input.value = task.text;
        input.placeholder = `${period.title}任务`;
        input.addEventListener("input", () => {
          task.text = input.value;
          renderOverview();
        });

        const edit = document.createElement("button");
        edit.className = "row-icon edit";
        edit.type = "button";
        edit.title = "编辑任务";
        edit.textContent = "✎";
        edit.addEventListener("click", () => input.focus());

        const remove = document.createElement("button");
        remove.className = "row-icon delete";
        remove.type = "button";
        remove.title = "删除任务";
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          state[groupName][period.key].splice(index, 1);
          renderAllTasks();
        });

        row.append(input, edit, remove);
      }

      list.appendChild(row);
    });

    if (!state[groupName][period.key].length) {
      const empty = document.createElement("p");
      empty.className = "empty-line";
      empty.textContent = mode === "today" ? "暂无任务" : "暂无任务，点击右上角添加";
      list.appendChild(empty);
    }

    card.append(head, list);
    container.appendChild(card);
  }
}

function renderAllTasks() {
  renderTaskGroup(els.todayTasks, "todayTasks", "today");
  renderTaskGroup(els.tomorrowPlanFull, "tomorrowPlan", "tomorrow");
  renderTomorrowReminders();
  renderOverview();
}

function cleanPeriods(periods, forceUndone = false) {
  const result = createEmptyPeriods();
  for (const period of PERIODS) {
    result[period.key] = (periods[period.key] || [])
      .map((task) => ({
        text: String(task.text || "").trim(),
        done: forceUndone ? false : Boolean(task.done)
      }))
      .filter((task) => task.text.length > 0);
  }
  return result;
}

function overviewSource() {
  if (state.view === "tomorrow") return { data: state.tomorrowPlan, title: "计划" };
  if (state.view === "future") {
    const future = createEmptyPeriods();
    state.futurePlans.filter((plan) => !plan.imported).forEach((plan) => {
      if (future[plan.period]) future[plan.period].push({ text: plan.text, done: false });
    });
    return { data: future, title: "未来" };
  }
  return { data: state.todayTasks, title: "任务" };
}

function renderOverview() {
  const source = overviewSource();
  const total = countTasks(source.data).total;

  els.overviewStats.innerHTML = PERIODS.map((period) => {
    const count = (source.data[period.key] || []).filter((task) => task.text.trim()).length;
    return `
      <div class="overview-item ${period.tone}">
        <span>${period.title}${source.title}</span>
        <strong>${count}</strong>
        <em>个</em>
      </div>
    `;
  }).join("");

  els.overviewStats.insertAdjacentHTML("afterbegin", `
    <div class="overview-item total">
      <span>${state.view === "future" ? "未来计划总数" : state.view === "tomorrow" ? "全天计划任务" : "今日任务总数"}</span>
      <strong>${total}</strong>
      <em>个</em>
    </div>
  `);
}

function switchView(view) {
  state.view = view;
  els.views.forEach((item) => item.classList.toggle("active-view", item.id === `${view}View`));
  els.navItems.forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  renderOverview();
}

async function loadToday() {
  const data = await api("/api/today");
  state.date = data.date;
  state.todayTasks = data.todayTasks || createEmptyPeriods();
  state.tomorrowPlan = data.tomorrowPlan || createEmptyPeriods();

  els.currentDate.textContent = `${data.date}（${weekText(data.date)}）`;
  const tomorrow = addDays(data.date, 1);
  els.tomorrowDate.textContent = `${tomorrow}（${weekText(tomorrow)}）`;
  els.futureTargetDate.value = tomorrow;
  els.sourceHint.textContent = sourceText(data.source, data.todayFileExists);
  els.unfinishedReason.value = data.unfinishedReason || "";
  els.summary.value = data.summary || "";

  renderAllTasks();
}

async function saveToday(targetMessage = els.saveMessage) {
  els.saveButton.disabled = true;
  els.saveTomorrowButton.disabled = true;
  targetMessage.textContent = "保存中...";

  try {
    await api("/api/save", {
      method: "POST",
      body: JSON.stringify({
        date: state.date,
        todayTasks: cleanPeriods(state.todayTasks),
        unfinishedReason: els.unfinishedReason.value,
        summary: els.summary.value,
        tomorrowPlan: cleanPeriods(state.tomorrowPlan, true)
      })
    });

    targetMessage.textContent = "已保存";
    await loadHistory();
    setTimeout(() => {
      targetMessage.textContent = "";
    }, 2200);
  } catch (error) {
    targetMessage.textContent = error.message;
  } finally {
    els.saveButton.disabled = false;
    els.saveTomorrowButton.disabled = false;
  }
}

function completionFromMarkdown(markdown) {
  const start = markdown.indexOf("## 一、今日任务完成情况");
  if (start < 0) return { total: 0, done: 0, rate: 0 };
  const rest = markdown.slice(start);
  const next = rest.indexOf("\n## ", 1);
  const section = next < 0 ? rest : rest.slice(0, next);
  const matches = [...section.matchAll(/^-\s+\[( |x|X)\]\s+.+$/gm)];
  const total = matches.length;
  const done = matches.filter((match) => /\[(x|X)\]/.test(match[0])).length;
  const rate = total === 0 ? 0 : Math.round((done / total) * 1000) / 10;
  return { total, done, rate };
}

async function loadHistory() {
  const data = await api("/api/list");
  state.historyFiles = data.files || [];
  els.historyList.innerHTML = "";

  if (!state.historyFiles.length) {
    els.historyList.innerHTML = `<p class="empty-line">暂无历史记录</p>`;
    return;
  }

  for (const date of state.historyFiles.slice(0, 6)) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "recent-item";
    row.innerHTML = `<span>${date}（${weekText(date)}）</span><strong>查看</strong>`;
    row.addEventListener("click", () => loadLog(date));
    els.historyList.appendChild(row);

    api(`/api/log/${date}`)
      .then((log) => {
        const count = completionFromMarkdown(log.markdown);
        row.querySelector("strong").textContent = count.total ? `完成率 ${count.rate}%` : "无任务";
        row.classList.toggle("good", count.rate >= 70);
        row.classList.toggle("warn", count.rate > 0 && count.rate < 70);
      })
      .catch(() => {});
  }
}

async function loadLog(date) {
  try {
    const data = await api(`/api/log/${date}`);
    els.historyContent.textContent = data.markdown;
  } catch (error) {
    els.historyContent.textContent = error.message;
  }
}

function renderStats(data) {
  const cards = [
    { label: "任务总数", value: data.total, className: "blue", icon: "□" },
    { label: "已完成", value: data.done, className: "green", icon: "●" },
    { label: "未完成", value: data.undone, className: "red", icon: "○" },
    { label: "完成率", value: `${data.completionRate}%`, className: "purple", icon: "◔" }
  ];

  els.statsCards.innerHTML = cards.map((card) => `
    <article class="stat-card ${card.className}">
      <span>${card.label}</span>
      <strong>${card.value}</strong>
      <em>${card.icon}</em>
    </article>
  `).join("");

  els.progressValue.textContent = `${data.completionRate}%`;
  els.progressBar.style.width = `${Math.min(100, data.completionRate)}%`;
}

async function loadStats(type) {
  state.activeStatsType = type;
  els.weekStats.classList.toggle("active", type === "week");
  els.monthStats.classList.toggle("active", type === "month");

  try {
    const data = await api(`/api/stats/${type}`);
    renderStats(data);
  } catch (error) {
    els.statsCards.innerHTML = `<p class="empty-line">${error.message}</p>`;
  }
}

function renderTomorrowReminders() {
  els.tomorrowReminders.innerHTML = "";

  if (!state.futureReminders.length) {
    els.tomorrowReminders.innerHTML = `<p class="empty-line">当前没有进入提醒窗口的未来计划</p>`;
    return;
  }

  for (const plan of state.futureReminders) {
    const row = document.createElement("div");
    row.className = "reminder-item";
    row.innerHTML = `
      <div>
        <strong>${plan.text}</strong>
        <span>${plan.targetDate}（${weekText(plan.targetDate)}） · ${periodTitle(plan.period)} · 提前 ${plan.remindDays} 天提醒</span>
      </div>
    `;

    const importButton = document.createElement("button");
    importButton.type = "button";
    importButton.textContent = "纳入明日计划";
    importButton.addEventListener("click", () => importFuturePlan(plan, importButton));

    row.appendChild(importButton);
    els.tomorrowReminders.appendChild(row);
  }
}

function renderFuturePlans() {
  els.futurePlanList.innerHTML = "";
  const plans = state.futurePlans;

  if (!plans.length) {
    els.futurePlanList.innerHTML = `<p class="empty-line">暂无未来计划</p>`;
    return;
  }

  for (const plan of plans) {
    const item = document.createElement("div");
    item.className = `future-item ${plan.imported ? "imported" : ""}`;
    item.innerHTML = `
      <div>
        <strong>${plan.text}</strong>
        <span>${plan.targetDate}（${weekText(plan.targetDate)}） · ${periodTitle(plan.period)} · 提前 ${plan.remindDays} 天提醒${plan.imported ? " · 已纳入明日计划" : ""}</span>
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "future-actions";

    if (!plan.imported) {
      const importButton = document.createElement("button");
      importButton.type = "button";
      importButton.textContent = "纳入明日计划";
      importButton.addEventListener("click", () => importFuturePlan(plan, importButton));
      actions.appendChild(importButton);
    }

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "danger-button";
    deleteButton.textContent = "删除";
    deleteButton.addEventListener("click", async () => {
      await api(`/api/future-plans/${plan.id}`, { method: "DELETE" });
      await loadFuturePlans();
    });
    actions.appendChild(deleteButton);

    item.appendChild(actions);
    els.futurePlanList.appendChild(item);
  }
}

async function importFuturePlan(plan, button) {
  button.disabled = true;
  button.textContent = "正在纳入...";

  try {
    appendTomorrowTask(plan.period, plan.text);
    await saveToday(els.saveTomorrowMessage);
    await api(`/api/future-plans/${plan.id}/imported`, { method: "POST" });
    await loadFuturePlans();
    switchView("tomorrow");
  } catch (error) {
    button.textContent = error.message;
    button.disabled = false;
  }
}

async function loadFuturePlans() {
  const [plansData, reminderData] = await Promise.all([
    api("/api/future-plans"),
    api(`/api/future-reminders?date=${state.date || ""}`)
  ]);
  state.futurePlans = plansData.plans || [];
  state.futureReminders = reminderData.reminders || [];
  renderFuturePlans();
  renderTomorrowReminders();
  renderOverview();
}

async function addFuturePlan() {
  const payload = {
    text: els.futureText.value,
    targetDate: els.futureTargetDate.value,
    period: els.futurePeriod.value,
    remindDays: els.futureRemindDays.value
  };

  await api("/api/future-plans", {
    method: "POST",
    body: JSON.stringify(payload)
  });

  els.futureText.value = "";
  els.futureRemindDays.value = "3";
  await loadFuturePlans();
}

async function init() {
  try {
    await loadToday();
    await loadHistory();
    await loadFuturePlans();
    await loadStats("week");
  } catch (error) {
    els.sourceHint.textContent = error.message;
  }
}

els.navItems.forEach((item) => {
  item.addEventListener("click", () => switchView(item.dataset.view));
});
els.saveButton.addEventListener("click", () => saveToday(els.saveMessage));
els.saveTomorrowButton.addEventListener("click", () => saveToday(els.saveTomorrowMessage));
els.refreshHistory.addEventListener("click", loadHistory);
els.weekStats.addEventListener("click", () => loadStats("week"));
els.monthStats.addEventListener("click", () => loadStats("month"));
els.addFuturePlan.addEventListener("click", addFuturePlan);

init();
