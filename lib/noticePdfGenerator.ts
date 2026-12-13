import fs from "fs";
import path from "path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFPage, PDFFont, StandardFonts, rgb } from "pdf-lib";

export interface QuizNoticeData { quizName: string; }
export interface EventNoticeData { eventName: string; presenters: string | string[]; venue: string; date: string; time: string; additionalContent?: string; }
export interface WinnerItem { name: string; year: string; department: string; }
export interface QuizWinnersNoticeData { quizName: string; winners: WinnerItem[]; additionalContent?: string; }
export interface ParticipantItem { name: string; year: string; department: string; }
export interface ActiveParticipantsNoticeData { activityName: string; participants: ParticipantItem[]; additionalContent?: string; }
export interface PlacementNoticeData { activityName: string; link: string; additionalContent?: string; }

const TEMPLATE_DIRECTORY = path.join(process.cwd(), "public", "templates", "notices");
const FONT_DIRECTORY = path.join(process.cwd(), "public", "fonts");
const TEMPLATE_FILES = {
  quiz: "quiz_notice_template.pdf",
  event: "event_notice_template.pdf",
  winners: "quiz_winners_notice_template.pdf",
  participants: "active_participants_notice_template.pdf",
  placement: "placement_notice_template.pdf",
};
const FONT_FILES = {
  display: "BebasNeue-Regular.ttf",
  eventDisplay: "LeagueSpartan-Bold.ttf",
  sans: "Montserrat-Regular.ttf",
  sansBold: "Montserrat-SemiBold.ttf",
  serifBold: "LibreBaskerville-Bold.ttf",
  script: "ArchitectsDaughter-Regular.ttf",
};

interface NoticeFonts {
  display: PDFFont;
  eventDisplay: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  serifBold: PDFFont;
  script: PDFFont;
}

function safeText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shortText(value: unknown, maximumLength: number): string {
  const text = safeText(value);
  return text.length > maximumLength ? `${text.slice(0, maximumLength - 3)}...` : text;
}

function fitText(value: unknown, font: PDFFont, size: number, maximumWidth: number): string {
  const text = safeText(value);
  if (font.widthOfTextAtSize(text, size) <= maximumWidth) return text;

  let shortened = text;
  while (shortened.length > 4 && font.widthOfTextAtSize(`${shortened}...`, size) > maximumWidth) {
    shortened = shortened.slice(0, -1);
  }

  return `${shortened}...`;
}

function formatYear(year: string): string {
  const value = safeText(year).replace(/\s*year\s*/i, "");
  return value ? `${value} YEAR` : "";
}

function splitIntoChunks<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks.length ? chunks : [[]];
}

async function embedFont(document: PDFDocument, fileName: string, fallback: keyof typeof StandardFonts): Promise<PDFFont> {
  const filePath = path.join(FONT_DIRECTORY, fileName);
  return fs.existsSync(filePath)
    ? document.embedFont(fs.readFileSync(filePath), { subset: true })
    : document.embedFont(StandardFonts[fallback]);
}

async function loadFonts(document: PDFDocument): Promise<NoticeFonts> {
  document.registerFontkit(fontkit);
  return {
    display: await embedFont(document, FONT_FILES.display, "HelveticaBold"),
    eventDisplay: await embedFont(document, FONT_FILES.eventDisplay, "HelveticaBold"),
    sans: await embedFont(document, FONT_FILES.sans, "Helvetica"),
    sansBold: await embedFont(document, FONT_FILES.sansBold, "HelveticaBold"),
    serifBold: await embedFont(document, FONT_FILES.serifBold, "TimesRomanBold"),
    script: await embedFont(document, FONT_FILES.script, "Helvetica"),
  };
}

async function createTemplateDocument(templateFile: string) {
  const templatePath = path.join(TEMPLATE_DIRECTORY, templateFile);
  if (!fs.existsSync(templatePath)) throw new Error(`Notice template not found: ${templateFile}`);
  const document = await PDFDocument.create();
  return { document, fonts: await loadFonts(document), templateBytes: fs.readFileSync(templatePath) };
}

async function addTemplatePage(document: PDFDocument, templateBytes: Buffer): Promise<PDFPage> {
  const template = await PDFDocument.load(templateBytes);
  const [page] = await document.copyPages(template, [0]);
  document.addPage(page);
  return page;
}

function drawCentered(page: PDFPage, text: string, font: PDFFont, size: number, y: number, color: ReturnType<typeof rgb>, centreX = page.getWidth() / 2) {
  const line = safeText(text);
  page.drawText(line, { x: Math.max(8, centreX - font.widthOfTextAtSize(line, size) / 2), y, size, font, color });
}

function wrapText(text: string, font: PDFFont, size: number, maximumWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of safeText(text).split(" ").filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || font.widthOfTextAtSize(next, size) <= maximumWidth) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCenteredWrapped(page: PDFPage, text: string, font: PDFFont, size: number, startY: number, color: ReturnType<typeof rgb>, maximumWidth: number, maximumLines: number, centreX = page.getWidth() / 2, lineHeight = 1.15) {
  wrapText(text, font, size, maximumWidth).slice(0, maximumLines).forEach((line, index) => {
    drawCentered(page, line, font, size, startY - index * size * lineHeight, color, centreX);
  });
}

function drawQuizNotice(page: PDFPage, fonts: NoticeFonts, data: QuizNoticeData) {
  // The supplied Weekly Quiz template already contains the card and Student Corner link.
  // Centre the topic in the open space to the right of the question-mark artwork.
  drawCenteredWrapped(page, data.quizName || "QUIZ TOPIC", fonts.eventDisplay, 34, 305, rgb(1, 1, 1), 285, 2, 398, 1.12);
}

function drawEventNotice(page: PDFPage, fonts: NoticeFonts, data: EventNoticeData) {
  const white = rgb(1, 1, 1);
  const centre = page.getWidth() / 2;
  drawCenteredWrapped(page, data.eventName || "EVENT NAME", fonts.eventDisplay, 104, 1125, white, 880, 2, centre, 1.04);
  drawCentered(page, `EVENT DATE: ${safeText(data.date || "TBA")}`, fonts.sansBold, 42, 810, white, centre);
  drawCentered(page, safeText(data.time || "TBA"), fonts.sansBold, 38, 750, white, centre);
  drawCentered(page, `EVENT VENUE: ${safeText(data.venue || "TBA")}`, fonts.sansBold, 39, 690, white, centre);
  drawCentered(page, "PRESENTERS", fonts.sansBold, 46, 570, white, centre);
  const presenters = Array.isArray(data.presenters) ? data.presenters : String(data.presenters ?? "").split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
  presenters.slice(0, 5).forEach((presenter, index) => drawCentered(page, shortText(presenter, 50), fonts.sansBold, 36, 505 - index * 50, white, centre));
  if (safeText(data.additionalContent)) drawCenteredWrapped(page, safeText(data.additionalContent), fonts.sans, 31, 250, white, 760, 2, centre, 1.2);
}

function drawWinnersNotice(page: PDFPage, fonts: NoticeFonts, data: QuizWinnersNoticeData, winners: WinnerItem[], pageNumber: number, totalPages: number) {
  const gold = rgb(1, 0.74, 0.25);
  const white = rgb(1, 1, 1);
  const cyan = rgb(0.2, 0.9, 1);
  const centre = page.getWidth() / 2;
  drawCenteredWrapped(page, data.quizName || "QUIZ TITLE", fonts.eventDisplay, 48, 955, white, 780, 2, centre, 1.1);
  let y = 850;
  winners.forEach((winner) => {
    page.drawCircle({ x: 230, y: y + 8, size: 6, color: gold });
    page.drawText(shortText(winner.name || "Student Name", 36), { x: 253, y, size: 33, font: fonts.serifBold, color: white });
    page.drawText(shortText(`${formatYear(winner.year)} - ${winner.department}`, 26), { x: 760, y: y + 6, size: 21, font: fonts.sansBold, color: cyan });
    y -= 65;
  });
  if (pageNumber === totalPages && safeText(data.additionalContent)) {
    drawCenteredWrapped(page, safeText(data.additionalContent), fonts.script, 27, 152, white, 740, 2, centre, 1.1);
  }
}

function drawParticipantsNotice(page: PDFPage, fonts: NoticeFonts, data: ActiveParticipantsNoticeData, participants: ParticipantItem[], pageNumber: number, totalPages: number) {
  const black = rgb(0.02, 0.02, 0.03);
  const blue = rgb(0.03, 0.25, 0.52);
  // Use the one rounded list area already in active_participants_notice_template.pdf.
  // Keep the activity name between the static heading and the existing rounded list panel.
  drawCenteredWrapped(page, data.activityName || "EVENT NAME", fonts.eventDisplay, 17, 278, rgb(0.72, 0.02, 0.08), 205, 2, page.getWidth() / 2, 1.08);
  let y = 225;
  participants.forEach((participant) => {
    const affiliationX = 154;
    const name = fitText(participant.name || "Student Name", fonts.serifBold, 11.6, affiliationX - 48);
    page.drawText(name, { x: 38, y, size: 11.6, font: fonts.serifBold, color: black });
    page.drawText(shortText(`${formatYear(participant.year)} - ${participant.department}`, 19), { x: affiliationX, y: y + 1, size: 8.8, font: fonts.sansBold, color: blue });
    y -= 18.5;
  });
  if (pageNumber === totalPages && safeText(data.additionalContent)) drawCenteredWrapped(page, safeText(data.additionalContent), fonts.sansBold, 8.8, 9, black, 220, 1, page.getWidth() / 2, 1.1);
}

function drawPlacementNotice(page: PDFPage, fonts: NoticeFonts, data: PlacementNoticeData) {
  const blue = rgb(0.02, 0.15, 0.4);
  const centre = page.getWidth() / 2;
  drawCenteredWrapped(page, data.activityName || "PLACEMENT PREPARATION", fonts.eventDisplay, 20, 245, blue, 230, 3, centre);
  drawCenteredWrapped(page, data.additionalContent || "Practice company-level questions and get placement-ready.", fonts.sansBold, 9, 120, blue, 230, 3, centre);
  drawCentered(page, safeText(data.link), fonts.sansBold, 6.5, 57, blue, centre);
}

export async function generateQuizNoticePdf(data: QuizNoticeData): Promise<Uint8Array> {
  const { document, fonts, templateBytes } = await createTemplateDocument(TEMPLATE_FILES.quiz);
  drawQuizNotice(await addTemplatePage(document, templateBytes), fonts, data);
  return document.save();
}
export async function generateEventNoticePdf(data: EventNoticeData): Promise<Uint8Array> {
  const { document, fonts, templateBytes } = await createTemplateDocument(TEMPLATE_FILES.event);
  drawEventNotice(await addTemplatePage(document, templateBytes), fonts, data);
  return document.save();
}
export async function generateQuizWinnersNoticePdf(data: QuizWinnersNoticeData): Promise<Uint8Array> {
  const { document, fonts, templateBytes } = await createTemplateDocument(TEMPLATE_FILES.winners);
  const groups = splitIntoChunks(data.winners || [], 11);
  for (const [index, group] of groups.entries()) drawWinnersNotice(await addTemplatePage(document, templateBytes), fonts, data, group, index + 1, groups.length);
  return document.save();
}
export async function generateActiveParticipantsNoticePdf(data: ActiveParticipantsNoticeData): Promise<Uint8Array> {
  const { document, fonts, templateBytes } = await createTemplateDocument(TEMPLATE_FILES.participants);
  const groups = splitIntoChunks(data.participants || [], 12);
  for (const [index, group] of groups.entries()) drawParticipantsNotice(await addTemplatePage(document, templateBytes), fonts, data, group, index + 1, groups.length);
  return document.save();
}
export async function generatePlacementNoticePdf(data: PlacementNoticeData): Promise<Uint8Array> {
  const { document, fonts, templateBytes } = await createTemplateDocument(TEMPLATE_FILES.placement);
  drawPlacementNotice(await addTemplatePage(document, templateBytes), fonts, data);
  return document.save();
}
export async function generateNoticePdf(noticeType: string, contentData: Record<string, unknown>): Promise<Uint8Array> {
  switch (noticeType) {
    case "QUIZ_NOTICE": return generateQuizNoticePdf(contentData as unknown as QuizNoticeData);
    case "EVENT_NOTICE": return generateEventNoticePdf(contentData as unknown as EventNoticeData);
    case "QUIZ_WINNERS_NOTICE": return generateQuizWinnersNoticePdf(contentData as unknown as QuizWinnersNoticeData);
    case "ACTIVE_PARTICIPANTS_NOTICE": return generateActiveParticipantsNoticePdf(contentData as unknown as ActiveParticipantsNoticeData);
    case "PLACEMENT_QUESTIONS_NOTICE": return generatePlacementNoticePdf(contentData as unknown as PlacementNoticeData);
    default: throw new Error(`Unsupported notice type: ${noticeType}`);
  }
}
