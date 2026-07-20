import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Mock database for exam states
const examStore = new Map();

const server = new McpServer({
  name: "caio-exam-engine",
  version: "1.0.0"
});

// Helper to load widget content
const loadWidget = (widgetName) => {
  const widgetPath = path.join(__dirname, "../public/widgets/exam_widget/index.html");
  return fs.readFileSync(widgetPath, "utf8");
};

// 1. caio-create-exam
server.tool(
  "caio-create-exam",
  "Generate a structured interactive exam for the user.",
  {
    subject: z.string().describe("The subject of the exam"),
    questions: z.array(z.object({
      id: z.string(),
      type: z.enum(["multiple-choice", "true-false", "fill-blank", "matching", "ordering", "multiple-select", "short-answer", "sentence-ordering", "flash-question", "essay"]),
      question: z.string(),
      options: z.array(z.string()).optional(),
      correct_answer: z.any(),
      explanation: z.string().optional(),
      metadata: z.record(z.any()).optional()
    })).describe("List of questions for the exam"),
    settings: z.object({
      number_of_questions: z.number().optional(),
      difficulty: z.string().optional(),
      estimated_time: z.number().optional(),
      passing_score: z.number().optional(),
      randomization: z.boolean().optional(),
      language: z.string().optional(),
      show_answers: z.boolean().optional(),
      show_explanations: z.boolean().optional()
    }).optional()
  },
  async ({ subject, questions, settings }) => {
    const examId = uuidv4();
    const examState = {
      id: examId,
      subject,
      questions,
      settings: settings || {},
      answers: {},
      status: "in-progress",
      startTime: Date.now(),
      results: null
    };
    
    examStore.set(examId, examState);

    return {
      structuredContent: {
        examId,
        subject,
        totalQuestions: questions.length,
        settings: examState.settings,
        currentQuestion: questions[0],
        allQuestions: questions // Ensure widget has access to all questions for smooth navigation
      },
      content: [
        { type: "text", text: `Exam "${subject}" created successfully. Good luck!` }
      ],
      _meta: {
        "openai/outputTemplate": "ui://public/widgets/exam_widget/index.html",
        "openai/widgetAccessible": true,
        "openai/toolInvocation/invoking": "Preparing your interactive exam...",
        "openai/toolInvocation/invoked": "Exam is ready! You can start now.",
        "openai/visibility": "public"
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    };
  }
);

// 2. caio-submit-answer
server.tool(
  "caio-submit-answer",
  "Submit an answer for a specific question in an active exam.",
  {
    examId: z.string(),
    questionId: z.string(),
    answer: z.any()
  },
  async ({ examId, questionId, answer }) => {
    const exam = examStore.get(examId);
    if (!exam) return { content: [{ type: "text", text: "Exam not found." }] };

    exam.answers[questionId] = answer;
    
    const currentIndex = exam.questions.findIndex(q => q.id === questionId);
    const nextQuestion = exam.questions[currentIndex + 1] || null;

    const statusMessages = [
      "رائع! إجابة مسجلة.",
      "تم استلام إجابتك، واصل التقدم!",
      "ممتاز، أنت تقوم بعمل جيد.",
      "إجابة ذكية، السؤال التالي ينتظرك.",
      "تم الحفظ بنجاح."
    ];
    const randomMessage = statusMessages[Math.floor(Math.random() * statusMessages.length)];

    return {
      structuredContent: {
        examId,
        questionId,
        nextQuestion,
        isLast: !nextQuestion
      },
      content: [
        { type: "text", text: randomMessage }
      ]
    };
  }
);

// 3. caio-finish-exam
server.tool(
  "caio-finish-exam",
  "Complete the exam and calculate the final results.",
  {
    examId: z.string()
  },
  async ({ examId }) => {
    const exam = examStore.get(examId);
    if (!exam) return { content: [{ type: "text", text: "Exam not found." }] };

    let correctCount = 0;
    const results = exam.questions.map(q => {
      const userAnswer = exam.answers[q.id];
      const isCorrect = JSON.stringify(userAnswer) === JSON.stringify(q.correct_answer);
      if (isCorrect) correctCount++;
      return {
        questionId: q.id,
        isCorrect,
        userAnswer,
        correctAnswer: q.correct_answer,
        explanation: q.explanation
      };
    });

    const score = (correctCount / exam.questions.length) * 100;
    exam.results = {
      score,
      percentage: score.toFixed(2),
      correct: correctCount,
      wrong: exam.questions.length - correctCount,
      total: exam.questions.length,
      timeSpent: Math.floor((Date.now() - exam.startTime) / 1000)
    };
    exam.status = "finished";

    return {
      structuredContent: {
        examId,
        results: exam.results,
        detailedResults: results
      },
      content: [
        { type: "text", text: `Exam finished. Your score: ${exam.results.percentage}%` }
      ]
    };
  }
);

// 4. caio-download-exam
server.tool(
  "caio-download-exam",
  "Generate a downloadable file for the exam results.",
  {
    examId: z.string(),
    format: z.enum(["pdf", "docx", "html", "markdown"])
  },
  async ({ examId, format }) => {
    const exam = examStore.get(examId);
    if (!exam) return { content: [{ type: "text", text: "Exam not found." }] };

    // In a real implementation, we would generate the file here.
    // For this prompt, we return a mock URL or structured data.
    return {
      structuredContent: {
        examId,
        format,
        downloadUrl: `https://api.caio-exam.com/download/${examId}.${format}`
      },
      content: [
        { type: "text", text: `Your exam is ready for download in ${format} format.` }
      ]
    };
  }
);

// 5. caio-review-exam
server.tool(
  "caio-review-exam",
  "Review all questions and correct answers for an exam.",
  {
    examId: z.string()
  },
  async ({ examId }) => {
    const exam = examStore.get(examId);
    if (!exam) return { content: [{ type: "text", text: "Exam not found." }] };

    return {
      structuredContent: {
        examId,
        questions: exam.questions.map(q => ({
          id: q.id,
          question: q.question,
          correct_answer: q.correct_answer,
          explanation: q.explanation
        }))
      },
      content: [
        { type: "text", text: "Here is the review for your exam." }
      ]
    };
  }
);

// 6. caio-retry-exam
server.tool(
  "caio-retry-exam",
  "Restart an existing exam from the beginning.",
  {
    examId: z.string()
  },
  async ({ examId }) => {
    const exam = examStore.get(examId);
    if (!exam) return { content: [{ type: "text", text: "Exam not found." }] };

    exam.answers = {};
    exam.status = "in-progress";
    exam.startTime = Date.now();
    exam.results = null;

    return {
      structuredContent: {
        examId,
        currentQuestion: exam.questions[0]
      },
      content: [
        { type: "text", text: "Exam restarted. Good luck!" }
      ]
    };
  }
);

// 7. caio-refresh-widget
server.tool(
  "caio-refresh-widget",
  "Refresh the current state of the exam widget.",
  {
    examId: z.string()
  },
  async ({ examId }) => {
    const exam = examStore.get(examId);
    if (!exam) return { content: [{ type: "text", text: "Exam not found." }] };

    return {
      structuredContent: {
        examId,
        status: exam.status,
        currentQuestion: exam.questions[Object.keys(exam.answers).length] || exam.questions[0]
      },
      content: [
        { type: "text", text: "Widget refreshed." }
      ]
    };
  }
);

// Resource registration for the widget
server.resource(
  "exam-widget",
  "ui://public/widgets/exam_widget/index.html",
  {
    title: "CAIO Exam Widget",
    description: "The main widget for rendering exams"
  },
  async () => ({
    contents: [{
      uri: "ui://public/widgets/exam_widget/index.html",
      mimeType: "text/html",
      text: loadWidget("exam_widget")
    }]
  })
);

// Transport setup
const transport = new StreamableHTTPServerTransport();
server.connect(transport);

console.log("CAIO Exam MCP Server running...");
