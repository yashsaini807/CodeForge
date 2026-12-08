# CodePilot AI

A beginner-friendly browser coding workspace with:
- AI code generation from a natural-language prompt
- AI debugging using your code and the last compiler/runtime error
- Python, Java and Rust execution through a Piston sandbox
- HTML preview in a sandboxed browser frame

## What you need

- Node.js 18 or newer
- An OpenAI API key (keep it private)
- Docker Desktop, for the local Piston code runner

## Start it on macOS

1. Extract the ZIP file.
2. Open Terminal and move into the extracted `CodePilot-AI` folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Open `.env` in a text editor and add your API key after `OPENAI_API_KEY=`.
   Set `OPENAI_MODEL` to a model available to your API account.
6. Install and open Docker Desktop.
7. In Terminal, run `docker compose up -d`.
8. Install the language runtimes in the Piston container. Open `http://localhost:2000` is not a setup page; use the Piston packages/runtime instructions for your deployment. If the image starts without Python, Java or Rust installed, install the required packages into the Piston instance using its documented package workflow.
9. In the project folder, run `npm start`.
10. Open `http://localhost:3000` in your browser.

## Important setup notes

- The app's AI features need a valid API key and a model name enabled for your account. The key stays in your local `.env` file and is used only by the server.
- The code runner defaults to `http://localhost:2000/api/v2`. You can point `PISTON_URL` at a Piston instance you control.
- The public Piston API may require authorization. This project is configured for a local Piston service instead.
- HTML is previewed in a sandboxed iframe. Python, Java and Rust are sent to Piston for isolated execution.
- This is a starter project, not a production hosting setup. Do not expose your local runner to the public internet. Review AI-generated code before running it, and do not put passwords, API keys or private information in prompts or code.

## Troubleshooting

- `Add your OpenAI API key...`: edit `.env`, save, then stop and restart `npm start`.
- `Runner unavailable`: make sure Docker Desktop is running and `docker compose up -d` succeeded.
- `runtime is not installed`: install that language in your Piston instance, then retry.
- If the model name is unavailable, set `OPENAI_MODEL` to a model your API account can use.
