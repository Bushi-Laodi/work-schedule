const express = require("express");
const fs = require("fs/promises");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const LOG_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(__dirname, "public");
const FUTURE_PLAN_FILE = path.join(__dirname, "future-plans.json");

const PERIODS = [
  { key: "morning", title: "上午" },
  { key: "afternoon", title: "下午" },
  { key: "evening", title: "晚上" }
];

const SECTION_TITLES = {
  today: "一、今日任务完成情况",
  unfinished: "二、未完成原因",
  summary: "三、今日总结",
  tomorrow: "四、明日计划"
};

app.use(express.json({ limit: "1mb" }));
app.use(express.static(PUBLIC_DIR));

function emptyPeriods() {
  return { morning: [], afternoon: [], evening: [] };
}

function normalizeTask(task, forceUndone = false) {
  if (typeof task === "string") {
    return { text: task.trim(), done: false };
  }

  return {
    text: String(task?.text || "").trim(),
    done: forceUndone ? false : Boolean(task?.done)
  };
}

function normalizePeriods(input, forceUndone = false) {
  const result = emptyPeriods();
  for (const period of PERIODS) {
    const tasks = Array.isArray(input?.[period.key]) ? input[period.key] : [];
    result[period.key] = tasks
      .map((task) => normalizeTask(task, forceUndone))
      .filter((task) => task.text.length > 0);
  }
  return result;
}

function toLocalDate(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function shiftDate(dateText, offsetDays) {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + offsetDays);
  return toLocalDate(date);
}

function isValidDateText(dateText) {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateText);
}

function logPath(dateText) {
  if (!isValidDateText(dateText)) {
    throw new Error("日期格式必须是 YYYY-MM-DD");
  }
  return path.join(monthDir(dateText), `${dateText}.md`);
}

function monthDir(dateText) {
  if (!isValidDateText(dateText)) {
    throw new Error("日期格式必须是 YYYY-MM-DD");
  }
  return path.join(LOG_DIR, dateText.slice(0, 7));
}

async function ensureLogDir(dateText) {
  if (dateText) {
    await fs.mkdir(monthDir(dateText), { recursive: true });
    return;
  }
  await fs.mkdir(LOG_DIR, { recursive: true });
}

async function readFuturePlans() {
  try {
    const content = await fs.readFile(FUTURE_PLAN_FILE, "utf8");
    const data = JSON.parse(content);
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writeFuturePlans(plans) {
  await fs.writeFile(FUTURE_PLAN_FILE, JSON.stringify(plans, null, 2), "utf8");
}

function isValidPeriod(period) {
  return PERIODS.some((item) => item.key === period);
}

function normalizeFuturePlan(input) {
  const text = String(input?.text || "").trim();
  const targetDate = String(input?.targetDate || "").trim();
  const period = String(input?.period || "morning").trim();
  const remindDays = Math.max(0, Number.parseInt(input?.remindDays ?? 1, 10) || 0);

  if (!text) throw new Error("未来计划内容不能为空");
  if (!isValidDateText(targetDate)) throw new Error("目标日期格式必须是 YYYY-MM-DD");
  if (!isValidPeriod(period)) throw new Error("时间段必须是 morning / afternoon / evening");

  return {
    id: String(Date.now()) + "-" + Math.random().toString(16).slice(2),
    text,
    targetDate,
    period,
    remindDays,
    imported: false,
    createdAt: new Date().toISOString()
  };
}

function reminderStartDate(plan) {
  return shiftDate(plan.targetDate, -Number(plan.remindDays || 0));
}

function isPlanInReminderWindow(plan, todayText) {
  if (plan.imported) return false;
  return todayText >= reminderStartDate(plan) && todayText <= plan.targetDate;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readLogIfExists(dateText) {
  const filePath = logPath(dateText);
  if (!(await fileExists(filePath))) return null;
  return fs.readFile(filePath, "utf8");
}

function sectionPattern(title) {
  return new RegExp(`^##\\s+${escapeRegExp(title)}\\s*$`, "m");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractSection(markdown, title) {
  const startMatch = markdown.match(sectionPattern(title));
  if (!startMatch || startMatch.index === undefined) return "";

  const start = startMatch.index + startMatch[0].length;
  const rest = markdown.slice(start);
  const nextMatch = rest.match(/^##\s+/m);
  const end = nextMatch?.index === undefined ? rest.length : nextMatch.index;
  return rest.slice(0, end).trim();
}

function parseTasks(sectionMarkdown, forceUndone = false) {
  const result = emptyPeriods();
  let currentKey = null;

  for (const rawLine of sectionMarkdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    const period = PERIODS.find((item) => line === `### ${item.title}` || line === item.title);
    if (period) {
      currentKey = period.key;
      continue;
    }

    const taskMatch = line.match(/^-\s+\[( |x|X)\]\s+(.+)$/);
    if (currentKey && taskMatch) {
      result[currentKey].push({
        done: forceUndone ? false : taskMatch[1].toLowerCase() === "x",
        text: taskMatch[2].trim()
      });
    }
  }

  return result;
}

function parseLog(markdown) {
  const todaySection = extractSection(markdown, SECTION_TITLES.today);
  const tomorrowSection = extractSection(markdown, SECTION_TITLES.tomorrow);

  return {
    todayTasks: parseTasks(todaySection),
    unfinishedReason: extractSection(markdown, SECTION_TITLES.unfinished),
    summary: extractSection(markdown, SECTION_TITLES.summary),
    tomorrowPlan: parseTasks(tomorrowSection, true)
  };
}

function renderTaskLines(tasks) {
  if (!tasks.length) return "";
  return tasks
    .map((task) => `- [${task.done ? "x" : " "}] ${task.text}`)
    .join("\n");
}

function renderPeriodBlock(periods) {
  return PERIODS.map((period) => {
    const lines = renderTaskLines(periods[period.key]);
    return `### ${period.title}\n\n${lines}`;
  }).join("\n\n");
}

function renderMarkdown(data) {
  const date = data.date;
  const todayTasks = normalizePeriods(data.todayTasks);
  const tomorrowPlan = normalizePeriods(data.tomorrowPlan, true);
  const unfinishedReason = String(data.unfinishedReason || "").trim();
  const summary = String(data.summary || "").trim();

  return `# ${date} 日计划与复盘

## ${SECTION_TITLES.today}

${renderPeriodBlock(todayTasks)}

## ${SECTION_TITLES.unfinished}

${unfinishedReason}

## ${SECTION_TITLES.summary}

${summary}

## ${SECTION_TITLES.tomorrow}

${renderPeriodBlock(tomorrowPlan)}
`;
}

async function listLogFiles() {
  await ensureLogDir();
  const entries = await fs.readdir(LOG_DIR, { withFileTypes: true });
  const monthDirs = entries.filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}$/.test(entry.name));
  const files = [];

  for (const month of monthDirs) {
    const monthPath = path.join(LOG_DIR, month.name);
    const monthEntries = await fs.readdir(monthPath, { withFileTypes: true });
    for (const entry of monthEntries) {
      if (entry.isFile() && /^\d{4}-\d{2}-\d{2}\.md$/.test(entry.name)) {
        const date = entry.name.replace(/\.md$/, "");
        if (date.startsWith(month.name)) {
          files.push(date);
        }
      }
    }
  }

  return files.sort().reverse();
}

function countTodayTasks(markdown) {
  const section = extractSection(markdown, SECTION_TITLES.today);
  const matches = section.matchAll(/^-\s+\[( |x|X)\]\s+.+$/gm);
  let total = 0;
  let done = 0;

  for (const match of matches) {
    total += 1;
    if (/\[(x|X)\]/.test(match[0])) done += 1;
  }

  return { total, done, undone: total - done };
}

function currentWeekRange(todayText) {
  const date = new Date(`${todayText}T00:00:00`);
  const day = date.getDay() || 7;
  const start = new Date(date);
  start.setDate(date.getDate() - day + 1);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: toLocalDate(start), end: toLocalDate(end) };
}

async function calculateStats(rangeType) {
  const today = toLocalDate();
  const files = await listLogFiles();
  const range = rangeType === "week"
    ? currentWeekRange(today)
    : { start: today.slice(0, 7) + "-01", end: today.slice(0, 7) + "-31" };

  const selected = files.filter((date) => date >= range.start && date <= range.end);
  const stats = { total: 0, done: 0, undone: 0 };

  for (const date of selected) {
    const markdown = await fs.readFile(logPath(date), "utf8");
    const count = countTodayTasks(markdown);
    stats.total += count.total;
    stats.done += count.done;
    stats.undone += count.undone;
  }

  const completionRate = stats.total === 0 ? 0 : Math.round((stats.done / stats.total) * 1000) / 10;
  return { ...stats, completionRate, startDate: range.start, endDate: range.end };
}

app.get("/api/today", async (req, res) => {
  try {
    await ensureLogDir();
    const today = toLocalDate();
    const yesterday = shiftDate(today, -1);
    const todayMarkdown = await readLogIfExists(today);

    if (todayMarkdown !== null) {
      const parsed = parseLog(todayMarkdown);
      res.json({
        date: today,
        yesterday,
        todayFileExists: true,
        source: "today",
        markdown: todayMarkdown,
        ...parsed
      });
      return;
    }

    const yesterdayMarkdown = await readLogIfExists(yesterday);
    const yesterdayPlan = yesterdayMarkdown
      ? parseLog(yesterdayMarkdown).tomorrowPlan
      : emptyPeriods();

    res.json({
      date: today,
      yesterday,
      todayFileExists: false,
      source: yesterdayMarkdown ? "yesterday" : "empty",
      markdown: "",
      todayTasks: normalizePeriods(yesterdayPlan, true),
      unfinishedReason: "",
      summary: "",
      tomorrowPlan: emptyPeriods()
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/save", async (req, res) => {
  try {
    const { date } = req.body || {};
    if (!isValidDateText(date)) {
      res.status(400).json({ error: "日期格式必须是 YYYY-MM-DD" });
      return;
    }

    await ensureLogDir(date);
    const markdown = renderMarkdown(req.body);
    await fs.writeFile(logPath(date), markdown, "utf8");
    res.json({ ok: true, date, file: `${date.slice(0, 7)}/${date}.md` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/list", async (req, res) => {
  try {
    res.json({ files: await listLogFiles() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/log/:date", async (req, res) => {
  try {
    const date = req.params.date;
    if (!isValidDateText(date)) {
      res.status(400).json({ error: "日期格式必须是 YYYY-MM-DD" });
      return;
    }

    const filePath = logPath(date);
    const resolved = path.resolve(filePath);
    const resolvedLogDir = path.resolve(LOG_DIR);
    if (!resolved.startsWith(resolvedLogDir + path.sep)) {
      res.status(400).json({ error: "非法文件路径" });
      return;
    }

    if (!(await fileExists(filePath))) {
      res.status(404).json({ error: "日志文件不存在" });
      return;
    }

    res.json({ date, markdown: await fs.readFile(filePath, "utf8") });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/stats/week", async (req, res) => {
  try {
    res.json(await calculateStats("week"));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/stats/month", async (req, res) => {
  try {
    res.json(await calculateStats("month"));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/future-plans", async (req, res) => {
  try {
    const plans = await readFuturePlans();
    res.json({
      plans: plans
        .slice()
        .sort((a, b) => String(a.targetDate).localeCompare(String(b.targetDate)))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/future-plans", async (req, res) => {
  try {
    const plans = await readFuturePlans();
    const plan = normalizeFuturePlan(req.body);
    plans.push(plan);
    await writeFuturePlans(plans);
    res.json({ ok: true, plan });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/future-reminders", async (req, res) => {
  try {
    const today = isValidDateText(req.query.date) ? req.query.date : toLocalDate();
    const plans = await readFuturePlans();
    res.json({
      date: today,
      reminders: plans
        .filter((plan) => isPlanInReminderWindow(plan, today))
        .sort((a, b) => String(a.targetDate).localeCompare(String(b.targetDate)))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/future-plans/:id/imported", async (req, res) => {
  try {
    const plans = await readFuturePlans();
    const plan = plans.find((item) => item.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: "未来计划不存在" });
      return;
    }

    plan.imported = true;
    plan.importedAt = new Date().toISOString();
    await writeFuturePlans(plans);
    res.json({ ok: true, plan });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/api/future-plans/:id", async (req, res) => {
  try {
    const plans = await readFuturePlans();
    const nextPlans = plans.filter((item) => item.id !== req.params.id);
    if (nextPlans.length === plans.length) {
      res.status(404).json({ error: "未来计划不存在" });
      return;
    }

    await writeFuturePlans(nextPlans);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

ensureLogDir()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Daily Plan Review is running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("启动失败：", error);
    process.exit(1);
  });
