# Sandbox UI
##Features:
Code Editor: Write and edit programs using Monaco Editor with syntax highlighting.
Language Selection: Choose a programming language for coding and execution.
Code Execution: Submit source code to the backend through an API.
Output Panel: View standard output (stdout) and standard error (stderr) separately.
Execution Statistics: View execution time and memory usage.
Live Output: Display execution output as it becomes available.
Generated Code Preview: View generated code in a collapsible section.
Execution Status: Track whether code is queued, running, completed, failed or timed out.

`##Technologies used:`
React + TypeScript + Vite, Tailwind, shadcn-style components, Monaco, TanStack Query, Axios

##Installation:
`npm install`

##Run the Application:
Start the mock API server in the first terminal:
`npm run mock`

Start the frontend development server in a second terminal:
` npm run dev `
The frontend runs at http://localhost:5173 and the mock API runs at port 8787.

## API contract
//expected end points
| Method |               Path                     | Response |
| POST   | `/api/executions` `{ language, code }` | `{ id }` |
| GET    | `/api/executions/:id`                  | `{ id,status,stdout,stderr,exitCode,    durationMs, memoryKb, generatedCode }` |
| GET    |      `/api/executions/:id/stream`      | NDJSON: `{"type":"stdout"\|"stderr","data":"..."}` per line |

`status` is one of `queued | running | completed | failed | timeout`.

queued – Execution request is waiting.
running – Code is being executed.
completed – Execution finished successfully.
failed – Execution encountered an error.
timeout – Execution exceeded the allowed time.

The UI polls the status endpoint until a terminal state; with "Live output" on it also reads the stream.

`Backend Configuration:`
To connect the frontend to a different backend, configure the `VITE_API_URL` environment variable with the backend URL.
