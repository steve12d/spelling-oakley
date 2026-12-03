# Spelling Bee — Oakley College

Fork of [spelling-bee](https://github.com/steve12d/spelling-bee) with the Oakley College (Gran Canaria) spelling lists. Add each new list to `all_words` / `all_phrases` in `spelling.js`, keyed by ISO year+week (e.g. `202642`). The latest week loads by default; older weeks via `?week=YYYYWW`.

There are two games, each with its own word lists:

- **Spidey Spelling** (`/`): lists in `spelling.js`.
- **Super Keeper** (`/keeper/`): a penalty-saving football game. You are the goalkeeper; spell the word with no slips and no peeking to make the save. Lists in `keeper/words.js`.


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