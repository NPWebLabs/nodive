# Third-party work

**Freefall**, https://github.com/walidboulanouar/freefall. NoDive's multilingual risk words (`src/services/safety/risk-words.ts`) come from Freefall. Its instant commands, Preview and Guide modes, typing pace on Windows 11 and on-screen companion follow Freefall's design. No Freefall artwork is used.

> MIT License. Copyright (c) 2026 Freefall contributors
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

**REA**, https://github.com/morluto/rea (MIT), was used to inspect this app's own release build. None of its code is included.

Speech models: Kroko ASR (https://huggingface.co/Banafo/Kroko-ASR) and Silero VAD, run with sherpa-onnx. OCR: Tesseract.

Bundled libraries: Anthropic TypeScript SDK (Apache-2.0), ExcelJS (MIT), docx (MIT), Mammoth (BSD-2-Clause), unpdf and PDF.js (MIT, Apache-2.0), ws (MIT), GSAP (GreenSock standard licence), Instrument Sans (OFL).

Voice models: 3D-Speaker CAM++ (Apache-2.0, https://github.com/modelscope/3D-Speaker) and GTCRN noise removal (MIT, https://github.com/Xiaobin-Rong/gtcrn).

Diagrams on paper (`src/renderer/scripts/diagram.js`, `sketchy.js`, `src/services/agent/diagram.ts`) come from the author's own OmniPilot AI.

Learning from tasks follows the published idea of ReasoningBank (https://arxiv.org/abs/2509.25140): recall, act, reflect, merge. Step-by-step routines follow Agent Workflow Memory (https://github.com/zorazrw/agent-workflow-memory), helpful and harmful counts follow ACE (https://github.com/ace-agent/ace), and keeping earlier versions follows Voyager (https://github.com/MineDojo/Voyager). No code from any of them is included.
