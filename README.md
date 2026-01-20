# Context Memory Management

**Author:** [Deepak Srinivasa](https://www.linkedin.com/in/deepak-srinivasa/) (AI and Automation Consultant)

A demonstration of hierarchical context memory management for AI applications, built as part of the [Base Thesis Build Challenge](https://www.basethesis.com/blog/the-build-challenge).

## Introduction

### The Build Challenge

This project was created for the **Base Thesis Build Challenge**, a hands-on initiative encouraging developers to explore and build with emerging AI paradigms. The challenge focuses on practical implementations that push the boundaries of how AI systems can maintain context, memory, and state across interactions.

**Challenge Link:** [https://www.basethesis.com/blog/the-build-challenge](https://www.basethesis.com/blog/the-build-challenge)

### What This Project Demonstrates

This project implements a **sales agent simulation** that demonstrates sophisticated context memory management. The agent (Priya from HDFC Bank) conducts multi-turn voice conversations to pitch a credit card, while maintaining persistent memory about the prospect across multiple sessions.

The key innovation is a **hierarchical memory architecture** inspired by computer memory systems, enabling fast context retrieval while maintaining long-term persistence.

---

## Context Memory Management Approach

### The Core Insight: Computer Memory as Analogy

Just as computers use a hierarchy of storage (registers → cache → RAM → SSD → cloud) with different speed/persistence trade-offs, AI applications need a similar hierarchy for context management.

![Memory Hierarchy Analogy](docs/ComputerMemory-ContextMemory-Analogy.jpeg)

### Memory Layers

| Layer | Name | Purpose | Persistence | Access Time |
|-------|------|---------|-------------|-------------|
| **L1** | Current Utterance | Raw user input for the current turn | Volatile (in-memory) | 0ms |
| **L0** | Session History | Parsed facts from current conversation | Session-scoped | <10ms |
| **L2** | Session Prospect Model | Accumulated prospect knowledge for this session | Session-scoped | <30ms |
| **L3** | Permanent Prospect Model | Cross-session knowledge about the prospect | Permanent | <50ms |
| **L4** | Transcripts | Complete conversation archives (JSON) | Permanent | N/A (not queried at runtime) |

### Key Design Principles

1. **Fast Retrieval Over Cold Storage**: The system prioritizes <100ms semantic retrieval of relevant context rather than querying large archives at runtime.

2. **Fact Extraction, Not Raw Storage**: Instead of storing entire conversation transcripts in the context window, the system extracts structured facts that can be efficiently retrieved and composed.

3. **Layered Persistence**: Session-specific context (L0, L2) is kept separate from cross-session knowledge (L3), allowing the agent to "remember" prospects across multiple calls while maintaining session boundaries.

4. **Append-Only Archives**: Raw transcripts (L4) are preserved for debugging and analysis but never queried during inference, keeping runtime fast.

### How It Works in Practice

1. **User speaks** → Audio captured and sent for transcription
2. **Transcript received** → System queries L2/L3 for relevant prospect facts
3. **Context composed** → Relevant facts + conversation history assembled
4. **LLM inference** → Response generated with full context
5. **Fact extraction** → New facts extracted asynchronously and stored in L2/L3
6. **Response delivered** → Text-to-speech converts response to audio

This architecture enables the agent to maintain coherent, personalized conversations across multiple sessions while keeping inference fast and context-efficient.

---

## Architecture

### Applications

This project contains two Electron applications:

#### 1. Sales Agent (`npm run sales-agent`)

A voice-based sales simulation where an AI agent conducts credit card sales calls.

**Features:**
- Voice input/output using Web Audio API
- Speech-to-text via OpenAI Whisper
- LLM responses via GPT-4o
- Text-to-speech via ElevenLabs
- Multi-session support (up to 3 sessions per prospect)
- Persistent memory across sessions

**UI:** Mobile-optimized interface (440x956) simulating a phone call experience.

#### 2. Context Inspector (`npm run inspector`)

A debugging tool to visualize and inspect the memory layers.

**Features:**
- View all memory layers (L0, L2, L3, L4)
- See facts stored at each layer
- Timeline view of fact creation/updates
- Clear all memory data
- Auto-refresh when data changes

### Tech Stack

| Component | Technology |
|-----------|------------|
| Platform | Electron 33 |
| Language | TypeScript 5.6 |
| Speech-to-Text | OpenAI Whisper API |
| LLM | OpenAI GPT-4o |
| Text-to-Speech | ElevenLabs |
| Fact Storage | Custom FactStore (JSON-based with embeddings support via Vectra) |
| Audio | Web Audio API, MediaRecorder |

### Project Structure

```
context-mgmt/
├── electron/
│   ├── sales-agent-main.ts      # Sales Agent entry point
│   ├── sales-agent-preload.ts   # Preload script (IPC bridge)
│   ├── inspector-main.ts        # Inspector entry point
│   ├── inspector-preload.ts     # Inspector preload script
│   ├── core/
│   │   ├── facts/               # FactStore implementation
│   │   │   ├── FactStore.ts     # Core fact storage engine
│   │   │   ├── embeddings.ts    # Embedding generation
│   │   │   └── types.ts         # Fact type definitions
│   │   ├── memory/              # Memory layer management
│   │   │   ├── sales-layers.ts  # L0, L2, L3 layer logic
│   │   │   ├── sales-session-manager.ts
│   │   │   └── sales-transcript.ts
│   │   └── sales/               # Sales agent logic
│   │       ├── inference.ts     # LLM interaction
│   │       ├── context-builder.ts
│   │       ├── fact-extractor.ts
│   │       └── prompts.ts
│   ├── config/                  # Configuration
│   ├── ipc/                     # IPC handlers
│   ├── utils/                   # OpenAI, ElevenLabs clients
│   └── windows/                 # Window management
├── src/
│   ├── sales-agent.html         # Sales Agent UI
│   └── inspector.html           # Inspector UI
├── docs/
│   └── ComputerMemory-ContextMemory-Analogy.jpeg
├── package.json
├── tsconfig.json
└── .env.example
```

---

## Setup Instructions

### Prerequisites

- **Node.js** 18+
- **npm** 8+
- **OpenAI API Key** - [Get one here](https://platform.openai.com/api-keys)
- **ElevenLabs API Key** - [Get one here](https://elevenlabs.io/api)

### Installation

1. **Clone the repository**

   ```bash
   git clone https://github.com/YOUR_USERNAME/context-mgmt.git
   cd context-mgmt
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Configure environment variables**

   Copy the example environment file and add your API keys:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` and add your keys:

   ```env
   OPENAI_API_KEY=sk-your-openai-api-key-here
   ELEVENLABS_API_KEY=your-elevenlabs-api-key-here
   ```

4. **Build the project**

   ```bash
   npm run build
   ```

### Running the Applications

#### Sales Agent

```bash
npm run sales-agent
```

This launches the voice-based sales simulation. See the [How to Use](#how-to-use) section for detailed instructions.

#### Context Inspector

```bash
npm run inspector
```

This opens the memory inspector where you can:
- View facts stored in each memory layer
- See the timeline of fact creation
- Monitor how context accumulates across turns
- Clear all memory data for testing

---

## How to Use

### Sales Agent: Complete Walkthrough

#### Starting Your First Call (Session 1)

1. **Launch the Sales Agent**
   ```bash
   npm run sales-agent
   ```

2. **Initiate the call** — "Session 1" is selected by default. Click the **"New Call"** button to start.

3. **Agent speaks first** — Priya (the sales agent) will greet you and begin the conversation. Wait for her to finish speaking.

4. **Your turn to speak:**
   - Click the **microphone button once** to start recording (the icon turns red)
   - Speak your response into the microphone
   - Click the **microphone button again** to stop recording and send your response

5. **Continue the conversation** — The agent will process your input and respond. Repeat step 4 for each turn.

6. **Natural conversation flow** — The agent is programmed to guide the conversation through a sales pitch. Around the 5th-6th turn, she will begin wrapping up, and will close the call by the 7th turn.

#### Continuing with Session 2 and Session 3

After completing Session 1, you can continue with follow-up sessions to see memory persistence in action:

1. **Start Session 2** — Simply click the **"Session 2"** button. The agent will automatically initiate the call (no need to click "New Call").

2. **Notice the memory** — The agent remembers details from Session 1 and will reference them naturally in the conversation.

3. **Start Session 3** — Click the **"Session 3"** button to begin the third and final session.

> **Note:** The "New Call" button is only needed for the first session. Subsequent sessions start automatically when you click their respective session buttons.

#### Microphone Controls Summary

| Action | Result |
|--------|--------|
| Click mic button (when gray) | Start recording (turns red) |
| Click mic button (when red) | Stop recording and send |

### Inspecting Memory with Context Inspector

Run the inspector alongside or after using the Sales Agent:

```bash
npm run inspector
```

**What you can explore:**
- **L0 (Session History)** — Facts extracted from the current conversation
- **L2 (Session Prospect)** — Accumulated knowledge for the current session
- **L3 (Permanent Prospect)** — Cross-session knowledge that persists
- **L4 (Transcripts)** — Complete conversation archives

The inspector auto-refreshes when new data is written, so you can watch facts accumulate in real-time during a conversation.

---

## License

MIT

---

## Acknowledgments

- Built for the [Base Thesis Build Challenge](https://www.basethesis.com/blog/the-build-challenge)
- Memory hierarchy concept inspired by computer architecture principles
- Voice synthesis powered by [ElevenLabs](https://elevenlabs.io)
- Language model by [OpenAI](https://openai.com)

---

## Author

**[Deepak Srinivasa](https://www.linkedin.com/in/deepak-srinivasa/)** — AI and Automation Consultant
