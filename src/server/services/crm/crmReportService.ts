import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import { prisma } from '../../db/prisma';

export interface CrmReportSummary {
  totalLeads: number;
  wonLeads: number;
  lostLeads: number;
  conversionRate: number;
  byChannel: Array<{
    channelId: string;
    channelName: string;
    categoryName: string;
    total: number;
    won: number;
    lost: number;
    conversionRate: number;
    revenue: number;
  }>;
  byEmployee: Array<{
    userId: string;
    fullName: string;
    totalTasks: number;
    completedTasks: number;
    avgReactionSeconds: number;
    avgExecutionSeconds: number;
    overdueCount: number;
  }>;
  stageLosses: Array<{
    stageTitle: string;
    lostCount: number;
    reasons: string[];
  }>;
}

export async function buildCrmReportSummary(input: {
  tenantId: string;
  from?: string;
  to?: string;
}): Promise<CrmReportSummary> {
  const leadWhere: Record<string, unknown> = { tenantId: input.tenantId };
  const taskWhere: Record<string, unknown> = { tenantId: input.tenantId };
  if (input.from || input.to) {
    const createdAt: Record<string, Date> = {};
    if (input.from) {
      const d = new Date(input.from);
      if (!Number.isNaN(d.getTime())) createdAt.gte = d;
    }
    if (input.to) {
      const d = new Date(input.to);
      if (!Number.isNaN(d.getTime())) createdAt.lte = d;
    }
    if (Object.keys(createdAt).length > 0) {
      leadWhere.createdAt = createdAt;
      taskWhere.createdAt = createdAt;
    }
  }

  const [leads, tasks, users] = await Promise.all([
    prisma.crmLead.findMany({
      where: leadWhere,
      include: {
        channel: { select: { id: true, name: true } },
        category: { select: { name: true } },
        currentStage: { select: { title: true } },
      },
    }),
    prisma.crmWorkTask.findMany({
      where: taskWhere,
    }),
    prisma.userAccount.findMany({
      where: { tenantId: input.tenantId },
      select: { id: true, fullName: true },
    }),
  ]);

  const userMap = new Map(users.map((u) => [u.id, u.fullName]));

  const channelMap = new Map<
    string,
    {
      channelId: string;
      channelName: string;
      categoryName: string;
      total: number;
      won: number;
      lost: number;
      revenue: number;
    }
  >();

  let wonLeads = 0;
  let lostLeads = 0;
  const stageLossMap = new Map<string, { lostCount: number; reasons: Set<string> }>();

  for (const lead of leads) {
    if (lead.status === 'WON') wonLeads++;
    if (lead.status === 'LOST') {
      lostLeads++;
      const sTitle = lead.currentStage?.title || 'Mərhələsiz';
      const entry = stageLossMap.get(sTitle) ?? { lostCount: 0, reasons: new Set<string>() };
      entry.lostCount++;
      if (lead.lossReason) entry.reasons.add(lead.lossReason);
      stageLossMap.set(sTitle, entry);
    }

    const ch = channelMap.get(lead.channelId) ?? {
      channelId: lead.channelId,
      channelName: lead.channel.name,
      categoryName: lead.category.name,
      total: 0,
      won: 0,
      lost: 0,
      revenue: 0,
    };
    ch.total++;
    if (lead.status === 'WON') {
      ch.won++;
      ch.revenue += lead.estimatedValue || 0;
    } else if (lead.status === 'LOST') {
      ch.lost++;
    }
    channelMap.set(lead.channelId, ch);
  }

  const empMap = new Map<
    string,
    {
      userId: string;
      fullName: string;
      totalTasks: number;
      completedTasks: number;
      reactionSum: number;
      reactionCount: number;
      execSum: number;
      execCount: number;
      overdueCount: number;
    }
  >();

  const now = new Date();
  for (const t of tasks) {
    const uid = t.assignedUserId || 'unassigned';
    const e = empMap.get(uid) ?? {
      userId: uid,
      fullName: uid === 'unassigned' ? 'Təyin edilməyib' : userMap.get(uid) || 'Əməkdaş',
      totalTasks: 0,
      completedTasks: 0,
      reactionSum: 0,
      reactionCount: 0,
      execSum: 0,
      execCount: 0,
      overdueCount: 0,
    };
    e.totalTasks++;
    if (t.status === 'COMPLETED') e.completedTasks++;
    if (t.reactionSeconds !== null) {
      e.reactionSum += t.reactionSeconds;
      e.reactionCount++;
    }
    if (t.executionSeconds !== null) {
      e.execSum += t.executionSeconds;
      e.execCount++;
    }
    if ((t.delaySeconds ?? 0) > 0 || (t.dueAt && t.status !== 'COMPLETED' && t.dueAt < now)) {
      e.overdueCount++;
    }
    empMap.set(uid, e);
  }

  const totalLeads = leads.length;
  return {
    totalLeads,
    wonLeads,
    lostLeads,
    conversionRate: totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 1000) / 10 : 0,
    byChannel: Array.from(channelMap.values())
      .map((c) => ({
        ...c,
        conversionRate: c.total > 0 ? Math.round((c.won / c.total) * 1000) / 10 : 0,
        revenue: Math.round(c.revenue * 100) / 100,
      }))
      .sort((a, b) => b.total - a.total),
    byEmployee: Array.from(empMap.values())
      .map((e) => ({
        userId: e.userId,
        fullName: e.fullName,
        totalTasks: e.totalTasks,
        completedTasks: e.completedTasks,
        avgReactionSeconds: e.reactionCount > 0 ? Math.round(e.reactionSum / e.reactionCount) : 0,
        avgExecutionSeconds: e.execCount > 0 ? Math.round(e.execSum / e.execCount) : 0,
        overdueCount: e.overdueCount,
      }))
      .sort((a, b) => b.totalTasks - a.totalTasks),
    stageLosses: Array.from(stageLossMap.entries())
      .map(([stageTitle, data]) => ({
        stageTitle,
        lostCount: data.lostCount,
        reasons: Array.from(data.reasons).slice(0, 5),
      }))
      .sort((a, b) => b.lostCount - a.lostCount),
  };
}

export async function generateCrmReportXlsx(summary: CrmReportSummary): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Web Onlive CRM';
  wb.created = new Date();

  const chSheet = wb.addWorksheet('Kanallar');
  chSheet.columns = [
    { header: 'Kanal', key: 'channelName', width: 26 },
    { header: 'Kateqoriya', key: 'categoryName', width: 20 },
    { header: 'Ümumi müraciət', key: 'total', width: 16 },
    { header: 'Satış (WON)', key: 'won', width: 14 },
    { header: 'İtirilən (LOST)', key: 'lost', width: 15 },
    { header: 'Çevrilmə (%)', key: 'conversionRate', width: 14 },
    { header: 'Məbləğ (AZN)', key: 'revenue', width: 16 },
  ];
  chSheet.getRow(1).font = { bold: true };
  for (const row of summary.byChannel) chSheet.addRow(row);

  const empSheet = wb.addWorksheet('Əməkdaş SLA');
  empSheet.columns = [
    { header: 'Əməkdaş', key: 'fullName', width: 26 },
    { header: 'Cəmi tapşırıq', key: 'totalTasks', width: 14 },
    { header: 'Tamamlanan', key: 'completedTasks', width: 14 },
    { header: 'Ort. reaksiya (san)', key: 'avgReactionSeconds', width: 18 },
    { header: 'Ort. icra (san)', key: 'avgExecutionSeconds', width: 16 },
    { header: 'Gecikmə sayı', key: 'overdueCount', width: 14 },
  ];
  empSheet.getRow(1).font = { bold: true };
  for (const row of summary.byEmployee) empSheet.addRow(row);

  const lossSheet = wb.addWorksheet('İtirilən mərhələlər');
  lossSheet.columns = [
    { header: 'Mərhələ', key: 'stageTitle', width: 28 },
    { header: 'İtirilən say', key: 'lostCount', width: 15 },
    { header: 'Səbəblər', key: 'reasonsText', width: 40 },
  ];
  lossSheet.getRow(1).font = { bold: true };
  for (const row of summary.stageLosses) {
    lossSheet.addRow({
      stageTitle: row.stageTitle,
      lostCount: row.lostCount,
      reasonsText: row.reasons.join(', '),
    });
  }

  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw);
}

export async function generateCrmReportPdf(summary: CrmReportSummary): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fontRegular = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    const fontBold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    if (fs.existsSync(fontRegular)) doc.font(fontRegular);

    if (fs.existsSync(fontBold)) doc.font(fontBold);
    doc.fontSize(18).fillColor('#FF4E00').text('Müraciət və Müştəri Yolu — Hesabat');
    if (fs.existsSync(fontRegular)) doc.font(fontRegular);
    doc
      .fontSize(10)
      .fillColor('#555555')
      .text(`Tarix: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
    doc.moveDown();

    doc
      .fontSize(11)
      .fillColor('#111111')
      .text(
        `Cəmi müraciət: ${summary.totalLeads}   |   Satışa çevrilən: ${summary.wonLeads}   |   İtirilən: ${summary.lostLeads}   |   Çevrilmə faizi: ${summary.conversionRate}%`
      );
    doc.moveDown(1.2);

    if (fs.existsSync(fontBold)) doc.font(fontBold);
    doc.fontSize(13).fillColor('#111111').text('1. Kanallar üzrə nəticələr');
    if (fs.existsSync(fontRegular)) doc.font(fontRegular);
    doc.fontSize(10);
    if (summary.byChannel.length === 0) {
      doc.fillColor('#666666').text('Məlumat yoxdur.');
    } else {
      for (const ch of summary.byChannel) {
        doc
          .fillColor('#222222')
          .text(
            `• ${ch.channelName} (${ch.categoryName}): ${ch.total} müraciət, ${ch.won} satış (${ch.conversionRate}%), ${ch.revenue} AZN`
          );
      }
    }
    doc.moveDown();

    if (fs.existsSync(fontBold)) doc.font(fontBold);
    doc.fontSize(13).fillColor('#111111').text('2. Əməkdaşlar üzrə SLA və reaksiya');
    if (fs.existsSync(fontRegular)) doc.font(fontRegular);
    doc.fontSize(10);
    if (summary.byEmployee.length === 0) {
      doc.fillColor('#666666').text('Məlumat yoxdur.');
    } else {
      for (const e of summary.byEmployee) {
        doc
          .fillColor('#222222')
          .text(
            `• ${e.fullName}: ${e.completedTasks}/${e.totalTasks} tamamlanıb, ort. reaksiya ${e.avgReactionSeconds} san, ort. icra ${e.avgExecutionSeconds} san, gecikmə ${e.overdueCount}`
          );
      }
    }
    doc.moveDown();

    if (fs.existsSync(fontBold)) doc.font(fontBold);
    doc.fontSize(13).fillColor('#111111').text('3. Mərhələlər üzrə itirilən müştərilər');
    if (fs.existsSync(fontRegular)) doc.font(fontRegular);
    doc.fontSize(10);
    if (summary.stageLosses.length === 0) {
      doc.fillColor('#666666').text('İtirilən müştəri yoxdur.');
    } else {
      for (const s of summary.stageLosses) {
        doc
          .fillColor('#222222')
          .text(`• ${s.stageTitle}: ${s.lostCount} müştəri (${s.reasons.join(', ') || 'Səbəb qeyd edilməyib'})`);
      }
    }

    doc.end();
  });
}
