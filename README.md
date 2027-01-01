# Spelling Bee — Oakley College

Fork of [spelling-bee](https://github.com/steve12d/spelling-bee) with the Oakley College (Gran Canaria) spelling lists. Word lists live in `words/`, one file per child: `words/sister.js` and `words/brother.js`. Add each new list at the top of `words` and `phrases`, keyed by ISO year+week (e.g. `202648`). The latest week loads by default; older weeks via `?week=YYYYWW`.

The home page (`/`) is an app finder. There are three games:

- **Spidey Spelling** (`/spidey/`): plays Sister's lists.
- **Super Keeper** (`/keeper/`): a penalty-saving football game. You are the goalkeeper; spell the word with no slips and no peeking to make the save. Pick a keeper avatar, switch between Brother's and Sister's lists (or add `?list=sister`), and switch on Easy mode to drag letter tiles instead of typing (one free wrong box per word).
- **Hedgehog Dash** (`/dash/`): a speedy hedgehog races along a beach path with a robot in the way for every word. Spell it right (no slips, no peeking) and he jumps on the robot; words in a row make him faster and earn more stars. Bump a robot and he starts over (or goes back to the last checkpoint flag, if that's chosen in settings). Pick from 8 cartoon hedgehog heroes (colours, quill styles and accessories), the Brother/Sister list switch (`?list=sister`) and Easy mode.

Each game has a 🏠 Games button at the top left (from `home.js`). It asks before leaving, then goes back to the chooser.

The chooser and each game folder have their own `site.webmanifest`, and `install.js` registers the shared `sw.js` for each one. So you can install the chooser as one app with every game inside, or install each game as its own app.


## Spelling Bee Admin Tool

This tool helps automate sentence generation using OpenAI, serves the website locally, and allows calendar generation.

## Installation

1. Using `pipx` (recommended):
    ```bash
    python -m pip install pipx
    python -m pipx ensurepath
    pipx install .
    ```

2. Using pip:
    ```bash
    pip install .
    ```

3. Set up the `.env` file with your OpenAI API key:
    ```
    OPENAI_API_KEY=your_openai_api_key
    OPENAI_ORG_ID=your_openai_org_id
    ```

## Usage

### Introduce the latest words (manually)
Introduce the latest words into a comma-separated file called words.txt

### Generate Sentences
```bash
spellingbee --sentences
```