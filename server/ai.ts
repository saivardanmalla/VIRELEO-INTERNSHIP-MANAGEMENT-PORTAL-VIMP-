import { GoogleGenAI } from '@google/genai';
import { getSetting } from './security.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || getSetting('gemini_api_key', '')).trim();
  if (!apiKey) {
    throw new Error(
      'Gemini API key is not configured. Set GEMINI_API_KEY in .env or configure it in System Settings.'
    );
  }
  return new GoogleGenAI({ apiKey });
}

export interface ReportSummaryInput {
  internName: string;
  internshipRole: string;
  weekLabel: string;
  reports: Array<{
    report_date: string;
    tasks_completed: string;
    blockers: string;
    hours_spent: number;
    learning_notes: string;
    review_status: string;
  }>;
}

export async function summarizeWeeklyReports(input: ReportSummaryInput): Promise<{
  summary: string;
  highlights: string[];
  blockers: string[];
  recommendation: string;
}> {
  const ai = getGeminiClient();
  const reportLines = input.reports
    .map(
      (r, idx) =>
        `Day ${idx + 1} (${r.report_date}, ${r.hours_spent}h, Status: ${r.review_status}):\n- Tasks: ${r.tasks_completed}\n- Blockers: ${r.blockers || 'None'}\n- Learning: ${r.learning_notes || 'N/A'}`
    )
    .join('\n\n');

  const prompt = `You are an engineering internship mentor assistant for VIRELEO.
Summarize the following daily reports for ${input.internName} (${input.internshipRole}) during ${input.weekLabel}.

Return ONLY valid JSON with this exact shape (no markdown fences):
{
  "summary": "2-3 sentence executive summary of progress and consistency",
  "highlights": ["3 concise bullet points of key deliverables"],
  "blockers": ["any recurring or unresolved blockers, or empty array if none"],
  "recommendation": "1 concise recommendation for the mentor/admin"
}

Daily Reports:
${reportLines}`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  const raw = (response.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(raw);
  return {
    summary: String(parsed.summary || ''),
    highlights: Array.isArray(parsed.highlights) ? parsed.highlights.map(String) : [],
    blockers: Array.isArray(parsed.blockers) ? parsed.blockers.map(String) : [],
    recommendation: String(parsed.recommendation || ''),
  };
}

export interface EvaluationDraftInput {
  internName: string;
  internshipRole: string;
  periodLabel: string;
  trialStatus: string;
  countedWeeks: number;
  requiredWeeks: number;
  attendanceSummary: {
    presentDays: number;
    lateDays: number;
    absentDays: number;
    avgHours: number;
  };
  recentReports: Array<{
    report_date: string;
    tasks_completed: string;
    blockers: string;
    hours_spent: number;
    review_status: string;
  }>;
}

export interface EvaluationDraftResult {
  punctuality: number;
  task_completion: number;
  submission_quality: number;
  technical_quality: number;
  communication: number;
  consistency: number;
  strengths: string;
  improvement_areas: string;
  reviewer_comments: string;
}

export async function draftPerformanceEvaluation(
  input: EvaluationDraftInput
): Promise<EvaluationDraftResult> {
  const ai = getGeminiClient();
  const reportText = input.recentReports.length
    ? input.recentReports
        .map(
          (r) =>
            `${r.report_date} (${r.hours_spent}h, ${r.review_status}): ${r.tasks_completed}${r.blockers ? ` | Blockers: ${r.blockers}` : ''}`
        )
        .join('\n')
    : 'No recent daily reports submitted.';

  const prompt = `You are an internship performance reviewer at VIRELEO.
Draft a fair, constructive performance evaluation for ${input.internName} (${input.internshipRole}) for period "${input.periodLabel}".

Metrics:
- Trial Status: ${input.trialStatus}
- Progress: ${input.countedWeeks}/${input.requiredWeeks} counted weeks
- Attendance: ${input.attendanceSummary.presentDays} present, ${input.attendanceSummary.lateDays} late, ${input.attendanceSummary.absentDays} absent, avg ${input.attendanceSummary.avgHours.toFixed(1)} hrs/day

Recent Daily Reports:
${reportText}

Return ONLY valid JSON with this exact shape (no markdown fences, scores are numbers from 1.0 to 5.0 in 0.5 increments):
{
  "punctuality": 4.0,
  "task_completion": 4.0,
  "submission_quality": 4.0,
  "technical_quality": 4.0,
  "communication": 4.0,
  "consistency": 4.0,
  "strengths": "2-3 sentences highlighting concrete strengths",
  "improvement_areas": "1-2 sentences of actionable growth areas",
  "reviewer_comments": "2 sentences overall evaluation summary"
}`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  const raw = (response.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(raw);
  const clampScore = (val: unknown) => Math.min(5, Math.max(1, Math.round((Number(val) || 3.5) * 2) / 2));

  return {
    punctuality: clampScore(parsed.punctuality),
    task_completion: clampScore(parsed.task_completion),
    submission_quality: clampScore(parsed.submission_quality),
    technical_quality: clampScore(parsed.technical_quality),
    communication: clampScore(parsed.communication),
    consistency: clampScore(parsed.consistency),
    strengths: String(parsed.strengths || ''),
    improvement_areas: String(parsed.improvement_areas || ''),
    reviewer_comments: String(parsed.reviewer_comments || ''),
  };
}
