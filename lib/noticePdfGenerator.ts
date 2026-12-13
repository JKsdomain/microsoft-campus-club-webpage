import fs from "fs";
import path from "path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFPage, PDFFont, PDFImage, StandardFonts, rgb } from "pdf-lib";

export interface QuizNoticeData {
  quizName: string;
}

export interface EventNoticeData {
  eventName: string;
  presenters: string | string[];
  venue: string;
  date: string;
  time: string;
  additionalContent?: string;
}

export interface WinnerItem {
  name: string;
  year: string;
  department: string;
}

export interface QuizWinnersNoticeData {
  quizName: string;
  winners: WinnerItem[];
  additionalContent?: string;
}

export interface ParticipantItem {
  name: string;
  year: string;
  department: string;
}

export interface ActiveParticipantsNoticeData {
  activityName: string;
  participants: ParticipantItem[];
  additionalContent?: string;
}

export interface PlacementNoticeData {
  activityName: string;
  link: string;
  additionalContent?: string;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const FONT_DIRECTORY = path.join(process.cwd(), "public", "fonts");

const FONT_FILES = {
  display: "BebasNeue-Regular.ttf",
  eventDisplay: "LeagueSpartan-Bold.ttf",
  sans: "Montserrat-Regular.ttf",
  sansBold: "Montserrat-SemiBold.ttf",
  serifBold: "LibreBaskerville-Bold.ttf",
  script: "ArchitectsDaughter-Regular.ttf",
  serifDisplay: "DMSerifDisplay-Regular.ttf",
};

interface NoticeFonts {
  display: PDFFont;
  eventDisplay: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  serifBold: PDFFont;
  script: PDFFont;
  serifDisplay: PDFFont;
}

function safeText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .trim();
}

function shortText(value: unknown, maxLength: number): string {
  const text = safeText(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

function splitIntoChunks<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks.length > 0 ? chunks : [[]];
}

function formatYear(year: string): string {
  const cleanYear = safeText(year).replace(/\s*year\s*/i, "").trim();
  return cleanYear ? `${cleanYear} YEAR` : "";
}

async function embedFont(
  document: PDFDocument,
  fileName: string,
  fallback: keyof typeof StandardFonts
): Promise<PDFFont> {
  const filePath = path.join(FONT_DIRECTORY, fileName);

  if (fs.existsSync(filePath)) {
    return document.embedFont(fs.readFileSync(filePath), { subset: true });
  }

  return document.embedFont(StandardFonts[fallback]);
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
    serifDisplay: await embedFont(document, FONT_FILES.serifDisplay, "TimesRoman"),
  };
}

async function loadLogo(document: PDFDocument): Promise<PDFImage | null> {
  const logoPath = path.join(process.cwd(), "public", "images", "mcc-logo.jpeg");

  if (!fs.existsSync(logoPath)) {
    return null;
  }

  try {
    return await document.embedJpg(fs.readFileSync(logoPath));
  } catch {
    return null;
  }
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safeText(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    const nextLine = currentLine ? `${currentLine} ${word}` : word;

    if (font.widthOfTextAtSize(nextLine, size) <= maxWidth || !currentLine) {
      currentLine = nextLine;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }

  if (currentLine) {
    lines.push(currentLine);
  }

  return lines;
}

function drawCentered(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  y: number,
  color: ReturnType<typeof rgb>,
  maxWidth = PAGE_WIDTH - 70
) {
  const line = shortText(text, 90);
  const width = font.widthOfTextAtSize(line, size);

  page.drawText(line, {
    x: Math.max(30, (PAGE_WIDTH - width) / 2),
    y,
    size,
    font,
    color,
    maxWidth,
  });
}

function drawCenteredWrapped(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  startY: number,
  color: ReturnType<typeof rgb>,
  maxWidth: number,
  lineGap = 1.18,
  maxLines = 3
): number {
  const lines = wrapText(text, font, size, maxWidth).slice(0, maxLines);
  let y = startY;

  for (const line of lines) {
    const width = font.widthOfTextAtSize(line, size);

    page.drawText(line, {
      x: Math.max(28, (PAGE_WIDTH - width) / 2),
      y,
      size,
      font,
      color,
    });

    y -= size * lineGap;
  }

  return y;
}

function drawLine(
  page: PDFPage,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: ReturnType<typeof rgb>,
  thickness = 1,
  opacity = 1
) {
  page.drawLine({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    color,
    thickness,
    opacity,
  });
}

function drawNeonBackdrop(page: PDFPage, accent: ReturnType<typeof rgb>) {
  page.drawRectangle({
    x: 0,
    y: 0,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    color: rgb(0.015, 0.025, 0.1),
  });

  page.drawCircle({
    x: 95,
    y: 470,
    size: 155,
    color: accent,
    opacity: 0.08,
  });

  page.drawCircle({
    x: 535,
    y: 260,
    size: 190,
    color: rgb(0.44, 0.08, 0.8),
    opacity: 0.1,
  });

  for (let offset = -120; offset < 650; offset += 38) {
    drawLine(page, offset, 0, offset + 260, PAGE_HEIGHT, accent, 0.45, 0.2);
  }

  page.drawRectangle({
    x: 18,
    y: 18,
    width: PAGE_WIDTH - 36,
    height: PAGE_HEIGHT - 36,
    borderColor: accent,
    borderWidth: 1.2,
    opacity: 0.7,
  });
}

function drawTealBackdrop(page: PDFPage) {
  page.drawRectangle({
    x: 0,
    y: 0,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    color: rgb(0.06, 0.38, 0.36),
  });

  page.drawCircle({
    x: 105,
    y: 290,
    size: 220,
    color: rgb(0.6, 0.95, 0.92),
    opacity: 0.1,
  });

  page.drawCircle({
    x: 520,
    y: 560,
    size: 190,
    color: rgb(0.1, 0.9, 0.95),
    opacity: 0.1,
  });

  for (let x = 30; x < PAGE_WIDTH; x += 26) {
    for (let y = 70; y < PAGE_HEIGHT - 120; y += 26) {
      page.drawCircle({
        x,
        y,
        size: 0.7,
        color: rgb(0.85, 1, 1),
        opacity: 0.18,
      });
    }
  }
}

function drawLightTechBackdrop(page: PDFPage) {
  page.drawRectangle({
    x: 0,
    y: 0,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    color: rgb(0.91, 0.96, 1),
  });

  page.drawCircle({
    x: 510,
    y: 630,
    size: 220,
    color: rgb(0.68, 0.38, 0.92),
    opacity: 0.12,
  });

  page.drawCircle({
    x: 70,
    y: 220,
    size: 200,
    color: rgb(0.1, 0.7, 0.9),
    opacity: 0.09,
  });

  for (let x = -120; x < PAGE_WIDTH; x += 48) {
    drawLine(page, x, 0, x + 330, PAGE_HEIGHT, rgb(0.2, 0.45, 0.72), 0.5, 0.17);
  }

  page.drawRectangle({
    x: 18,
    y: 18,
    width: PAGE_WIDTH - 36,
    height: PAGE_HEIGHT - 36,
    borderColor: rgb(0.2, 0.45, 0.72),
    borderWidth: 1.1,
    opacity: 0.5,
  });
}

function drawHeader(
  page: PDFPage,
  fonts: NoticeFonts,
  logo: PDFImage | null,
  dark: boolean
) {
  const primary = dark ? rgb(1, 1, 1) : rgb(0.03, 0.12, 0.25);
  const secondary = dark ? rgb(0.2, 0.95, 1) : rgb(0, 0.32, 0.62);

  if (logo) {
    page.drawImage(logo, {
      x: 38,
      y: PAGE_HEIGHT - 92,
      width: 48,
      height: 48,
    });
  }

  page.drawText("MEPCO SCHLENK ENGINEERING COLLEGE", {
    x: 96,
    y: PAGE_HEIGHT - 55,
    size: 12,
    font: fonts.sansBold,
    color: primary,
  });

  page.drawText("(AUTONOMOUS), SIVAKASI", {
    x: 96,
    y: PAGE_HEIGHT - 70,
    size: 10,
    font: fonts.sansBold,
    color: primary,
  });

  page.drawText("MICROSOFT CAMPUS CLUB", {
    x: 96,
    y: PAGE_HEIGHT - 88,
    size: 9.5,
    font: fonts.sansBold,
    color: secondary,
  });

  drawLine(page, 38, PAGE_HEIGHT - 104, PAGE_WIDTH - 38, PAGE_HEIGHT - 104, secondary, 1, 0.55);
}

function drawFooter(page: PDFPage, fonts: NoticeFonts, text: string, dark: boolean) {
  const color = dark ? rgb(0.8, 0.9, 1) : rgb(0.06, 0.22, 0.35);

  drawLine(page, 40, 48, PAGE_WIDTH - 40, 48, color, 0.7, 0.4);
  drawCentered(page, text, fonts.sansBold, 8.5, 31, color);
}

async function createNoticeDocument() {
  const document = await PDFDocument.create();
  const fonts = await loadFonts(document);
  const logo = await loadLogo(document);

  return { document, fonts, logo };
}

function drawQuizPage(
  page: PDFPage,
  fonts: NoticeFonts,
  logo: PDFImage | null,
  quizName: string
) {
  const cyan = rgb(0.02, 0.84, 1);
  const lime = rgb(0.64, 1, 0.02);

  drawNeonBackdrop(page, cyan);
  drawHeader(page, fonts, logo, true);

  drawCentered(page, "WEEKLY", fonts.display, 70, 620, cyan);
  drawCentered(page, "QUIZ", fonts.display, 92, 540, lime);
  drawCentered(page, "THINK FAST. LEARN MORE. LEVEL UP.", fonts.sansBold, 12, 500, rgb(0.9, 1, 1));

  page.drawRectangle({
    x: 55,
    y: 265,
    width: PAGE_WIDTH - 110,
    height: 180,
    borderColor: rgb(0.3, 0.95, 1),
    borderWidth: 2,
    opacity: 0.9,
  });

  page.drawCircle({
    x: 145,
    y: 355,
    size: 58,
    borderColor: rgb(0.35, 0.95, 1),
    borderWidth: 3,
    opacity: 0.85,
  });

  page.drawText("?", {
    x: 118,
    y: 318,
    size: 98,
    font: fonts.display,
    color: rgb(0.35, 0.95, 1),
  });

  drawCenteredWrapped(
    page,
    quizName || "QUIZ TOPIC",
    fonts.eventDisplay,
    31,
    382,
    rgb(1, 1, 1),
    300,
    1.1,
    3
  );

  page.drawRectangle({
    x: 75,
    y: 105,
    width: PAGE_WIDTH - 150,
    height: 58,
    borderColor: lime,
    borderWidth: 1.4,
    opacity: 0.9,
  });

  drawCentered(page, "JOIN THE CHALLENGE", fonts.sansBold, 15, 137, lime);
  drawCentered(page, "microsoft-campus-club-webpage.vercel.app/students-corner", fonts.sansBold, 7.5, 119, cyan);

  drawFooter(page, fonts, "Every week. A new challenge.", true);
}

export async function generateQuizNoticePdf(data: QuizNoticeData): Promise<Uint8Array> {
  const { document, fonts, logo } = await createNoticeDocument();
  const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  drawQuizPage(page, fonts, logo, data.quizName);
  return document.save();
}

function drawEventPage(
  page: PDFPage,
  fonts: NoticeFonts,
  logo: PDFImage | null,
  data: EventNoticeData
) {
  drawTealBackdrop(page);
  drawHeader(page, fonts, logo, true);

  let y = drawCenteredWrapped(
    page,
    data.eventName || "EVENT NAME",
    fonts.eventDisplay,
    38,
    610,
    rgb(1, 1, 1),
    490,
    1.05,
    3
  );

  drawCentered(page, "EXPLORE. CONNECT. CONQUER.", fonts.sansBold, 13, y - 12, rgb(0.8, 1, 1));
  y -= 85;

  drawCentered(page, `EVENT DATE: ${safeText(data.date || "TBA")}`, fonts.sansBold, 15, y, rgb(1, 1, 1));
  drawCentered(page, safeText(data.time || "TBA"), fonts.sansBold, 13, y - 22, rgb(0.82, 1, 1));
  drawCentered(page, `EVENT VENUE: ${safeText(data.venue || "TBA")}`, fonts.sansBold, 14, y - 48, rgb(1, 1, 1));

  y -= 110;
  drawCentered(page, "PRESENTERS", fonts.sansBold, 17, y, rgb(0.82, 1, 1));
  y -= 26;

  const presenters = Array.isArray(data.presenters)
    ? data.presenters
    : String(data.presenters || "")
        .split(/[,;\n]+/)
        .map((presenter) => presenter.trim())
        .filter(Boolean);

  for (const presenter of presenters.slice(0, 6)) {
    drawCentered(page, presenter, fonts.sansBold, 15, y, rgb(1, 1, 1));
    y -= 22;
  }

  const extra = safeText(data.additionalContent);
  if (extra) {
    drawCenteredWrapped(page, extra, fonts.sans, 12, 175, rgb(0.94, 1, 1), 470, 1.25, 3);
  }

  drawFooter(page, fonts, "Think fast. Play smart. Conquer TechVerse.", true);
}

export async function generateEventNoticePdf(data: EventNoticeData): Promise<Uint8Array> {
  const { document, fonts, logo } = await createNoticeDocument();
  const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  drawEventPage(page, fonts, logo, data);
  return document.save();
}

function drawWinnersPage(
  page: PDFPage,
  fonts: NoticeFonts,
  logo: PDFImage | null,
  quizName: string,
  winners: WinnerItem[],
  pageNumber: number,
  totalPages: number,
  additionalContent?: string
) {
  const gold = rgb(1, 0.72, 0.2);
  const cyan = rgb(0.35, 0.9, 1);

  drawNeonBackdrop(page, rgb(0.65, 0.28, 1));
  drawHeader(page, fonts, logo, true);

  drawCentered(page, "QUIZ WINNERS", fonts.display, 56, 625, gold);
  drawCenteredWrapped(page, quizName || "WEEKLY QUIZ", fonts.eventDisplay, 22, 578, rgb(1, 1, 1), 460, 1.1, 2);

  drawLine(page, 55, 545, PAGE_WIDTH - 55, 545, gold, 1.2, 0.75);

  let y = 512;

  for (const winner of winners) {
    page.drawCircle({
      x: 65,
      y: y + 4,
      size: 3.5,
      color: gold,
    });

    page.drawText(shortText(winner.name || "Student Name", 34), {
      x: 82,
      y,
      size: 15,
      font: fonts.serifBold,
      color: rgb(1, 1, 1),
    });

    const affiliation = `${formatYear(winner.year)} - ${safeText(winner.department)}`;
    page.drawText(shortText(affiliation, 28), {
      x: 355,
      y: y + 1,
      size: 10.5,
      font: fonts.sansBold,
      color: cyan,
    });

    drawLine(page, 60, y - 9, PAGE_WIDTH - 60, y - 9, rgb(0.85, 0.75, 1), 0.45, 0.38);
    y -= 31;
  }

  if (pageNumber === totalPages && safeText(additionalContent)) {
    drawCenteredWrapped(
      page,
      safeText(additionalContent),
      fonts.script,
      17,
      112,
      rgb(1, 0.9, 0.55),
      470,
      1.1,
      2
    );
  }

  drawFooter(
    page,
    fonts,
    pageNumber === totalPages ? "Congratulations to all participants!" : `Quiz winners - Page ${pageNumber} of ${totalPages}`,
    true
  );
}

export async function generateQuizWinnersNoticePdf(data: QuizWinnersNoticeData): Promise<Uint8Array> {
  const { document, fonts, logo } = await createNoticeDocument();
  const groups = splitIntoChunks(data.winners || [], 13);

  groups.forEach((group, index) => {
    const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

    drawWinnersPage(
      page,
      fonts,
      logo,
      data.quizName,
      group,
      index + 1,
      groups.length,
      data.additionalContent
    );
  });

  return document.save();
}

function drawParticipantsPage(
  page: PDFPage,
  fonts: NoticeFonts,
  logo: PDFImage | null,
  activityName: string,
  participants: ParticipantItem[],
  pageNumber: number,
  totalPages: number,
  additionalContent?: string
) {
  const navy = rgb(0.03, 0.12, 0.28);
  const blue = rgb(0.05, 0.42, 0.75);

  drawLightTechBackdrop(page);
  drawHeader(page, fonts, logo, false);

  drawCentered(page, "ACTIVE PARTICIPANTS", fonts.serifDisplay, 30, 625, navy);
  drawCenteredWrapped(page, activityName || "ACTIVITY NAME", fonts.eventDisplay, 22, 586, rgb(0.8, 0.06, 0.15), 470, 1.08, 2);

  page.drawRectangle({
    x: 42,
    y: 150,
    width: PAGE_WIDTH - 84,
    height: 390,
    color: rgb(1, 1, 1),
    opacity: 0.16,
    borderColor: navy,
    borderWidth: 1.2,
    borderOpacity: 0.55,
  });

  let y = 505;

  for (const participant of participants) {
    page.drawText(shortText(participant.name || "Student Name", 33), {
      x: 70,
      y,
      size: 14,
      font: fonts.serifBold,
      color: navy,
    });

    const affiliation = `${formatYear(participant.year)} - ${safeText(participant.department)}`;
    page.drawText(shortText(affiliation, 27), {
      x: 350,
      y: y + 1,
      size: 10.5,
      font: fonts.sansBold,
      color: blue,
    });

    y -= 27;
  }

  if (pageNumber === totalPages && safeText(additionalContent)) {
    drawCenteredWrapped(page, safeText(additionalContent), fonts.sansBold, 11.5, 112, navy, 460, 1.2, 2);
  }

  drawFooter(
    page,
    fonts,
    pageNumber === totalPages
      ? "Microsoft Campus Club - Student Recognition Notice"
      : `Active participants - Page ${pageNumber} of ${totalPages}`,
    false
  );
}

export async function generateActiveParticipantsNoticePdf(
  data: ActiveParticipantsNoticeData
): Promise<Uint8Array> {
  const { document, fonts, logo } = await createNoticeDocument();
  const groups = splitIntoChunks(data.participants || [], 13);

  groups.forEach((group, index) => {
    const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

    drawParticipantsPage(
      page,
      fonts,
      logo,
      data.activityName,
      group,
      index + 1,
      groups.length,
      data.additionalContent
    );
  });

  return document.save();
}

export async function generatePlacementNoticePdf(data: PlacementNoticeData): Promise<Uint8Array> {
  const { document, fonts, logo } = await createNoticeDocument();
  const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const cyan = rgb(0.1, 0.9, 1);
  const lime = rgb(0.65, 1, 0.05);

  drawNeonBackdrop(page, cyan);
  drawHeader(page, fonts, logo, true);

  drawCentered(page, "PLACEMENT", fonts.display, 63, 620, cyan);
  drawCentered(page, "TRAINING", fonts.display, 63, 550, lime);

  drawCenteredWrapped(
    page,
    data.activityName || "PLACEMENT PREPARATION",
    fonts.eventDisplay,
    30,
    445,
    rgb(1, 1, 1),
    460,
    1.1,
    3
  );

  drawCenteredWrapped(
    page,
    data.additionalContent || "Empower yourself with practical company-level questions.",
    fonts.sansBold,
    14,
    300,
    rgb(0.9, 1, 1),
    440,
    1.2,
    3
  );

  drawCentered(page, safeText(data.link), fonts.sansBold, 8.5, 150, cyan);
  drawFooter(page, fonts, "Practice. Improve. Get placement-ready.", true);

  return document.save();
}

export async function generateNoticePdf(
  noticeType: string,
  contentData: Record<string, unknown>
): Promise<Uint8Array> {
  switch (noticeType) {
    case "QUIZ_NOTICE":
      return generateQuizNoticePdf(contentData as unknown as QuizNoticeData);
    case "EVENT_NOTICE":
      return generateEventNoticePdf(contentData as unknown as EventNoticeData);
    case "QUIZ_WINNERS_NOTICE":
      return generateQuizWinnersNoticePdf(contentData as unknown as QuizWinnersNoticeData);
    case "ACTIVE_PARTICIPANTS_NOTICE":
      return generateActiveParticipantsNoticePdf(contentData as unknown as ActiveParticipantsNoticeData);
    case "PLACEMENT_QUESTIONS_NOTICE":
      return generatePlacementNoticePdf(contentData as unknown as PlacementNoticeData);
    default:
      throw new Error(`Unsupported notice type: ${noticeType}`);
  }
}
