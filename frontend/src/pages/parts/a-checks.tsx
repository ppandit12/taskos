/**
 * Plain wording for each computer check (keys from backend/services/doctor.py).
 * Every row says what the thing is FOR, so a red row makes sense to a non-coder.
 */

export interface CheckWords {
  /** Title when it's fine. */
  name: string;
  /** Title when it's missing. */
  failTitle: string;
  /** What it is for, in one plain sentence. */
  purpose: string;
  /** What to do, in one plain sentence. */
  hint: string;
}

export const CHECK_WORDS: Record<string, CheckWords> = {
  python: {
    name: "Python 3.12", failTitle: "Python 3.12 or newer is missing",
    purpose: "TaskOS itself runs on this.", hint: "Install Python 3.12, then Check again.",
  },
  git: {
    name: "Git", failTitle: "Git is missing",
    purpose: "Downloads the Click project and records changes.", hint: "Install Git, then Check again.",
  },
  docker: {
    name: "Docker", failTitle: "Docker is not running",
    purpose: "Docker runs every test inside a sealed box.", hint: "Open Docker Desktop (install it first if needed), then Check again.",
  },
  harbor: {
    name: "Harbor 0.25", failTitle: "Harbor 0.25 is missing",
    purpose: "The official grading tool from the hackathon.", hint: "Install it with one command, then Check again.",
  },
  llm: {
    name: "AI model", failTitle: "AI model not signed in",
    purpose: "TaskOS uses Claude to write tasks.", hint: "Sign in once with one command.",
  },
  disk: {
    name: "Disk space", failTitle: "Not enough free disk space",
    purpose: "A full run needs about 10 GB for its sealed boxes.", hint: "Free up some space, then Check again.",
  },
  ui: {
    name: "Dashboard build", failTitle: "Dashboard not built yet",
    purpose: "A ready-made copy of this dashboard. Optional: you only need it to open the dashboard without developer tools.",
    hint: "Build it once with one command.",
  },
};

/** Very short names for summaries such as "Docker and AI sign-in need you." */
export const SHORT_NAME: Record<string, string> = {
  python: "Python", git: "Git", docker: "Docker", harbor: "Harbor", llm: "AI sign-in", disk: "Disk space", ui: "Dashboard build",
};

export function wordsFor(key: string, label: string): CheckWords {
  return CHECK_WORDS[key] ?? { name: label, failTitle: `${label} needs attention`, purpose: "", hint: "Follow the fix below, then Check again." };
}

const COMMAND_START = /^(winget|python|py|pip|sudo|apt|apt-get|brew|ant|npm|npx|cd|git|copy|cp|docker|choco|scoop)\b/i;

/**
 * Pull the runnable command out of a fix text, or null when the fix is prose only.
 *  "ant auth login   # or: copy …"                       -> "ant auth login"
 *  "Install Docker Desktop (winget install …), start it" -> "winget install Docker.DockerDesktop"
 */
export function commandFrom(fix: string | null | undefined): string | null {
  if (!fix) return null;
  const text = fix.trim();
  if (COMMAND_START.test(text)) return text.split(/\s+#/)[0].trim();
  const inParens = text.match(/\(([^)]+)\)/);
  if (inParens && COMMAND_START.test(inParens[1].trim())) return inParens[1].trim();
  return null;
}
