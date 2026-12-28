# Third-party work

**REA**, https://github.com/morluto/rea (MIT), was used to inspect this app's own release build. None of its code is included.

Speech models: Kroko ASR (https://huggingface.co/Banafo/Kroko-ASR) and Silero VAD, run with sherpa-onnx. OCR: Tesseract.

Bundled libraries: Anthropic TypeScript SDK (Apache-2.0), ExcelJS (MIT), docx (MIT), Mammoth (BSD-2-Clause), unpdf and PDF.js (MIT, Apache-2.0), ws (MIT), GSAP (GreenSock standard licence), Instrument Sans (OFL).

Voice models: 3D-Speaker CAM++ (Apache-2.0, https://github.com/modelscope/3D-Speaker) and GTCRN noise removal (MIT, https://github.com/Xiaobin-Rong/gtcrn).

Diagrams on paper (`src/renderer/scripts/diagram.js`, `sketchy.js`, `src/services/agent/diagram.ts`) come from the author's own OmniPilot AI.

Learning from tasks follows the published idea of ReasoningBank (https://arxiv.org/abs/2509.25140): recall, act, reflect, merge. Step-by-step routines follow Agent Workflow Memory (https://github.com/zorazrw/agent-workflow-memory), helpful and harmful counts follow ACE (https://github.com/ace-agent/ace), and keeping earlier versions follows Voyager (https://github.com/MineDojo/Voyager). No code from any of them is included.
