# TaskOS

**A factory that writes practice coding exercises for AI assistants, and proves each one is fair.**

Team MARG · Innodata AI Hackathon · Track 1 (Coding Task Factory)

## What it does, in plain words

1. **Reads a real project.** We use [Click](https://github.com/pallets/click), a popular Python library, frozen at version 8.5.1.
2. **Invents new features** for it with AI. Bug fixes are not allowed.
3. **Writes an exercise** for each feature: instructions, hidden tests, and a model answer.
4. **Proves the exercise is fair.** It must fail on the untouched project (score 0.0), pass with the model answer (score 1.0), and break nothing that already worked. The official grading tool, Harbor, checks this.
5. **Hands in five** exercises that differ in behaviour, not just wording, with a full evidence report.

You can watch all of this live in the dashboard, which explains every step without code.

## Run it

You need Python 3.12, Git, Docker Desktop (running) and access to Claude.

```bash
python -m venv .venv
.venv/Scripts/activate          # macOS/Linux: source .venv/bin/activate
pip install -e .
python -m backend doctor        # checks your machine and tells you how to fix anything missing
python -m backend ui            # opens the dashboard at http://127.0.0.1:8765
```

Or, from the command line only:

```bash
python -m backend run --repo click --ref 8.5.1 --n 5
```

No Docker or API key yet? Open the dashboard and choose **Watch a demo**.

## What you get

| Folder | Contents |
|---|---|
| `output/<run>/` | The five exercises, each in the official Harbor format, plus a `.zip` |
| `reports/<run>/report.html` | One page of evidence for the judges |

## Learn more

- [Full setup and every command](docs/SETUP.md)
- [System blueprint (PDF)](docs/TaskOS_System_Blueprint.pdf): architecture, screens, design decisions
- [Models and tools we used](docs/MODELS_AND_TOOLS.md)
