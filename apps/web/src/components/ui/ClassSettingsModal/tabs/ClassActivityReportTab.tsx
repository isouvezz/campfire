'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2, Download } from 'lucide-react';
import type { ActivityReportResponseDto } from '@campfire/shared';
import type { MemberActivityDetailResponseDto } from '@campfire/shared';
import type { MemberDetailState } from './ClassActivityReportTab/MemberDetailPanel';
import { RangeSelector } from './ClassActivityReportTab/RangeSelector';
import { ReportTable } from './ClassActivityReportTab/ReportTable';
import { presetToRange, toCsv, type Preset } from './ClassActivityReportTab/_lib';

interface Props {
  classId: string;
}

type ReportState = ActivityReportResponseDto | null | 'loading' | 'error';

export function ClassActivityReportTab({ classId }: Props) {
  const initial = presetToRange('7d');
  const [preset, setPreset] = useState<Preset>('7d');
  const [customStart, setCustomStart] = useState<string>(initial.start);
  const [customEnd, setCustomEnd] = useState<string>(initial.end);
  const [report, setReport] = useState<ReportState>(null);
  const [className, setClassName] = useState<string>('');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [detailMap, setDetailMap] = useState<Map<string, MemberDetailState>>(new Map());

  // className 로드 (CSV 파일명용)
  useEffect(() => {
    fetch(`/api/v1/classes/${classId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data?.name) setClassName(json.data.name);
      })
      .catch(() => {});
  }, [classId]);

  const fetchReport = useCallback(async () => {
    setReport('loading');
    const range =
      preset === 'custom'
        ? { start: customStart, end: customEnd }
        : presetToRange(preset);

    try {
      const res = await fetch(
        `/api/v1/classes/${classId}/activity/report?start=${range.start}&end=${range.end}`,
      );
      if (!res.ok) {
        setReport('error');
        return;
      }
      const json = (await res.json()) as ActivityReportResponseDto;
      setReport(json);
    } catch {
      setReport('error');
    }
  }, [classId, preset, customStart, customEnd]);

  const fetchMemberDetail = useCallback(async (userId: string) => {
    const range = preset === 'custom'
      ? { start: customStart, end: customEnd }
      : presetToRange(preset);

    setDetailMap((prev) => new Map(prev).set(userId, 'loading'));
    try {
      const res = await fetch(
        `/api/v1/classes/${classId}/activity/report/members/${userId}/detail?start=${range.start}&end=${range.end}`
      );
      if (!res.ok) {
        setDetailMap((prev) => new Map(prev).set(userId, 'error'));
        return;
      }
      const json = (await res.json()) as MemberActivityDetailResponseDto;
      setDetailMap((prev) => new Map(prev).set(userId, json.data));
    } catch {
      setDetailMap((prev) => new Map(prev).set(userId, 'error'));
    }
  }, [classId, preset, customStart, customEnd]);

  const handleRowClick = useCallback((userId: string) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null);
      return;
    }
    setExpandedUserId(userId);
    if (!detailMap.has(userId)) {
      void fetchMemberDetail(userId);
    }
  }, [expandedUserId, detailMap, fetchMemberDetail]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  function handleRangeChange(next: { preset: Preset; customStart: string; customEnd: string }) {
    setPreset(next.preset);
    setCustomStart(next.customStart);
    setCustomEnd(next.customEnd);
    setDetailMap(new Map());
    setExpandedUserId(null);
  }

  function handleDownloadCsv() {
    if (report === null || report === 'loading' || report === 'error') return;
    const { content, filename } = toCsv(report, className || classId);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const canDownload = report !== null && report !== 'loading' && report !== 'error';

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">활동 리포트</h3>
        <p className="mt-1 text-xs text-zinc-400">
          기간별 멤버 활동 통계. 메트릭: 채팅 시간 / 메시지 / 비디오 / 채널 dwell / 출석. 채팅과 비디오는 별도 집계 (채팅 페이지에 머문 시간 vs 비디오 강의 참여 시간).
        </p>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <RangeSelector
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          onChange={handleRangeChange}
        />
        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={!canDownload}
          className="flex items-center gap-1.5 rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={12} /> CSV 다운로드
        </button>
      </div>

      {report === 'loading' && (
        <div className="flex items-center justify-center p-12 text-zinc-500">
          <Loader2 className="mr-2 animate-spin" size={16} /> 리포트 생성 중...
        </div>
      )}
      {report === 'error' && (
        <div className="p-4 text-sm text-red-400">리포트 로드 실패</div>
      )}
      {report !== null && report !== 'loading' && report !== 'error' && (
        <>
          <div className="text-xs text-zinc-500">
            {report.data.range.start} ~ {report.data.range.end} ({report.data.range.totalDays}일)
          </div>
          {report.data.members.length === 0 ? (
            <div className="p-4 text-sm text-zinc-400">수강생이 없습니다.</div>
          ) : (
            <ReportTable
              members={report.data.members}
              totalDays={report.data.range.totalDays}
              detailMap={detailMap}
              expandedUserId={expandedUserId}
              onRowClick={handleRowClick}
            />
          )}
        </>
      )}
    </div>
  );
}
