import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { dbConnect } from "@/lib/db/dbConnect";
import { LeaderboardWeek, TestAttempt, Admin, OfficeBearer, AuditLog, ProposalModel } from "@/lib/db/models";
import { getAuthenticatedUser } from "@/lib/authHelper";

type LeaderboardConfig = {
  dbType: "PLACEMENT_QUESTIONS" | "GENERAL_QUIZ";
  label: "Placement Questions" | "General Quiz";
  shortLabel: "Placement" | "Quiz Winners";
  attemptTypes: string[];
};

function getLeaderboardConfig(activityType?: string | null): LeaderboardConfig {
  const normalized = String(activityType || "").toLowerCase();

  if (normalized.includes("quiz")) {
    return {
      dbType: "GENERAL_QUIZ",
      label: "General Quiz",
      shortLabel: "Quiz Winners",
      attemptTypes: ["General Quiz", "GENERAL_QUIZ", "QUIZ"],
    };
  }

  return {
    dbType: "PLACEMENT_QUESTIONS",
    label: "Placement Questions",
    shortLabel: "Placement",
    attemptTypes: ["Placement Questions", "PLACEMENT_QUESTIONS", "PLACEMENT"],
  };
}

async function getActivityTitle(config: LeaderboardConfig): Promise<string> {
  if (config.dbType !== "GENERAL_QUIZ") return config.label;

  const activeQuiz = await ProposalModel.findOne({
    type: "GENERAL_QUIZ",
    status: "APPROVED",
    isActive: true,
  }).sort({ reviewedAt: -1, createdAt: -1 });

  return activeQuiz?.title || "General Quiz";
}

// GET /api/leaderboard
// Returns a Placement or General Quiz leaderboard based on the optional ?type query parameter.
export async function GET(req: Request) {
  try {
    await dbConnect();
    const activityType = new URL(req.url).searchParams.get("type");
    const config = getLeaderboardConfig(activityType);

    // Placement retains support for older ALL records; Quiz Winners uses its own weekly record.
    let weekDoc = await LeaderboardWeek.findOne({
      activityType: {
        $in: config.dbType === "PLACEMENT_QUESTIONS"
          ? ["PLACEMENT_QUESTIONS", "Placement Questions", "ALL"]
          : ["GENERAL_QUIZ", "General Quiz"],
      },
    }).sort({ weekNumber: -1, createdAt: -1 });

    const isPublished = Boolean(weekDoc?.isPublished || weekDoc?.status === "PUBLISHED");
    const currentWeekNumber = weekDoc?.weekNumber || 1;
    const activityTitle = weekDoc?.activityTitle || await getActivityTitle(config);

    // Calculate rankings from persisted attempts for the requested activity type.
    const attempts = await TestAttempt.find({
      status: { $in: ["COMPLETED", "SUBMITTED"] },
      activityType: { $in: config.attemptTypes },
    })
      .sort({ score: -1, percentage: -1, submittedAt: 1 })
      .limit(200);

    // Deduplicate to take best attempt per student email
    const studentBestMap = new Map<string, any>();
    for (const att of attempts) {
      const key =
        att.studentEmailNormalized ||
        att.studentEmail?.toLowerCase() ||
        att.participant?.email?.toLowerCase() ||
        att.studentName ||
        att.participant?.username;

      if (!studentBestMap.has(key) || att.score > studentBestMap.get(key).score) {
        studentBestMap.set(key, att);
      }
    }

    const sortedUnique = Array.from(studentBestMap.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.percentage !== a.percentage) return b.percentage - a.percentage;
      return new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime();
    });

    const entries = sortedUnique.map((att, index) => ({
      rank: index + 1,
      username: att.studentName || att.participant?.username || "Student",
      email: att.studentEmail || att.participant?.email || "",
      department: att.department || "General",
      year: att.year || "1",
      section: att.section || "A",
      rollNumber: att.rollNumber || "N/A",
      score: att.score,
      totalQuestions: att.totalQuestions || 0,
      correctAnswersCount: att.correctAnswersCount || 0,
      wrongAnswersCount: att.wrongAnswersCount || 0,
      percentage: att.percentage,
      testType: config.label,
      timestamp: att.submittedAt
        ? new Date(att.submittedAt).toISOString().replace("T", " ").substring(0, 16)
        : "",
    }));

    if (!isPublished) {
      return NextResponse.json({
        isPublished: false,
        message: "Leaderboard will be available once it is published.",
        entries: [],
        publishedAt: null,
        publishedBy: null,
        publishedByRole: null,
        weekNumber: currentWeekNumber,
        activityType: config.label,
        activityTitle,
      });
    }

    return NextResponse.json({
      isPublished: true,
      publishedAt: weekDoc?.publishedAt ? new Date(weekDoc.publishedAt).toISOString() : null,
      publishedBy: weekDoc?.publishedBy || null,
      publishedByRole: weekDoc?.publishedByRole || null,
      entries,
      weekNumber: currentWeekNumber,
      activityType: config.label,
      activityTitle,
    });
  } catch (error: any) {
    console.error("❌ [API GET /leaderboard] Error:", error);
    return NextResponse.json(
      { message: "Failed to fetch leaderboard.", error: error.message },
      { status: 500 }
    );
  }
}

// POST /api/leaderboard
// Body: { action: "publish" | "unpublish" | "reset" }
export async function POST(req: Request) {
  try {
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const { action = "publish", activityType } = body;
    const config = getLeaderboardConfig(activityType);

    // 1. Authenticate Requester Session
    const cookieStore = await cookies();
    const authUser = await getAuthenticatedUser(cookieStore);

    if (!authUser) {
      return NextResponse.json(
        { message: `Unauthorized. You must be logged in as an Administrator or ${config.label} Office Bearer to perform this action.` },
        { status: 401 }
      );
    }

    const role = authUser.role;
    const actorName = authUser.name;
    const actorEmail = authUser.email;
    const obResponsibility = authUser.responsibility || "";

    // 2. Server-Side Authorization Check
    if (role === "OFFICE_BEARER") {
      const normalizedResp = obResponsibility.toLowerCase().replace(/_/g, " ").trim();
      const isAuthorized = config.dbType === "GENERAL_QUIZ"
        ? normalizedResp === "general quiz"
        : normalizedResp.includes("placement");

      if (!isAuthorized) {
        return NextResponse.json(
          {
            message: `Unauthorized: Office Bearer assigned to "${obResponsibility}" cannot manage the ${config.shortLabel} leaderboard.`,
          },
          { status: 403 }
        );
      }
    }

    // 3. Handle Reset action
    if (action === "reset") {
      const activityTitle = await getActivityTitle(config);
      let weekDoc = await LeaderboardWeek.findOne({
        activityType: { $in: [config.dbType, config.label] }
      }).sort({ weekNumber: -1, createdAt: -1 });

      const newWeekNumber = weekDoc ? (weekDoc.weekNumber + 1) : 1;

      // Create fresh week record
      const newWeek = await LeaderboardWeek.create({
        weekNumber: newWeekNumber,
        activityType: config.dbType,
        activityTitle,
        startDate: new Date(),
        endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "UNPUBLISHED",
        isPublished: false,
      });

      await AuditLog.create({
        actorId: actorEmail || null,
        actorType: role,
        actorName,
        actorEmail: actorEmail || undefined,
        role: role === "ADMIN" ? "Administrator" : "Office Bearer",
        action: "LEADERBOARD_RESET",
        module: `${config.shortLabel} Leaderboard`,
        targetId: newWeek._id,
        targetType: "LEADERBOARD_WEEK",
        metadata: {
          newWeekNumber,
          resetBy: actorName,
          timestamp: new Date(),
          activity: config.label,
        },
      });

      console.log(`🔄 [MONGODB ATLAS] ${config.shortLabel} leaderboard reset to Week ${newWeekNumber} by ${actorName}`);

      return NextResponse.json({
        success: true,
        message: `${config.shortLabel} leaderboard reset for new round (Week ${newWeekNumber}).`,
        isPublished: false,
        weekNumber: newWeekNumber,
        activityTitle,
      });
    }

    // 4. Update or Create MongoDB LeaderboardWeek Document
    let weekDoc = await LeaderboardWeek.findOne({
      activityType: { $in: [config.dbType, config.label] }
    }).sort({ weekNumber: -1, createdAt: -1 });

    if (!weekDoc) {
      weekDoc = new LeaderboardWeek({
        weekNumber: 1,
        activityType: config.dbType,
        activityTitle: await getActivityTitle(config),
        startDate: new Date(),
        endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });
    }

    const wasPublished = weekDoc.isPublished;
    const isPub = action !== "unpublish";
    if (config.dbType === "GENERAL_QUIZ") {
      weekDoc.activityTitle = await getActivityTitle(config);
    }
    weekDoc.isPublished = isPub;
    weekDoc.activityType = config.dbType;
    weekDoc.status = isPub ? "PUBLISHED" : "UNPUBLISHED";
    weekDoc.publishedAt = isPub ? new Date() : null;
    weekDoc.publishedBy = isPub ? actorName : null;
    weekDoc.publishedByRole = isPub ? role : null;
    await weekDoc.save();

    // 5. Create AuditLog Record
    await AuditLog.create({
      actorId: actorEmail || null,
      actorType: role,
      actorName,
      actorEmail: actorEmail || undefined,
      role: role === "ADMIN" ? "Administrator" : "Office Bearer",
      action: isPub ? "LEADERBOARD_PUBLISHED" : "LEADERBOARD_UNPUBLISHED",
      module: `${config.shortLabel} Leaderboard`,
      targetId: weekDoc._id,
      targetType: "LEADERBOARD_WEEK",
      originalValue: { isPublished: wasPublished, status: wasPublished ? "PUBLISHED" : "UNPUBLISHED" },
      modifiedValue: { isPublished: isPub, status: isPub ? "PUBLISHED" : "UNPUBLISHED" },
      metadata: {
        publisher: actorName,
        publisherRole: role,
        activity: config.label,
        timestamp: new Date(),
      },
    });

    console.log(`✅ [MONGODB ATLAS] ${config.shortLabel} leaderboard ${isPub ? "PUBLISHED" : "UNPUBLISHED"} by ${actorName} (${role})`);

    return NextResponse.json({
      success: true,
      isPublished: isPub,
      publishedAt: weekDoc.publishedAt ? new Date(weekDoc.publishedAt).toISOString() : null,
      publishedBy: weekDoc.publishedBy,
      publishedByRole: weekDoc.publishedByRole,
      weekNumber: weekDoc.weekNumber,
      activityType: config.label,
      activityTitle: weekDoc.activityTitle || config.label,
    });
  } catch (error: any) {
    console.error("❌ [API POST /leaderboard] Error:", error);
    return NextResponse.json(
      { message: "Failed to update leaderboard publication status.", error: error.message },
      { status: 500 }
    );
  }
}

