import {describe, expect, it} from 'vitest';
import {buildProposal, isWriteTool, toolsForMode, TOOL_DEFINITIONS} from './tools.js';

const toolNames = TOOL_DEFINITIONS.map(tool => tool.function.name);

describe('ai tools', () => {
  it('exposes read and write tools', () => {
    expect(toolNames).toContain('find_events');
    expect(toolNames).toContain('get_month_summary');
    expect(toolNames).toContain('create_event');
    expect(toolNames).toContain('save_payroll');
  });

  it('classifies write tools only', () => {
    for (const name of ['create_event', 'edit_event', 'cancel_event', 'complete_event', 'save_payroll', 'send_notification']) {
      expect(isWriteTool(name)).toBe(true);
    }
    for (const name of ['find_events', 'get_month_summary', 'list_projects', 'list_recorders', 'get_payroll']) {
      expect(isWriteTool(name)).toBe(false);
    }
  });

  it('builds a create_event proposal with a Vietnamese summary', () => {
    const proposal = buildProposal('create_event', {projectId: '_common', title: 'Chị Lan', startsAt: '2026-10-06T08:00:00.000Z'});
    expect(proposal.kind).toBe('create_event');
    expect(proposal.projectId).toBe('_common');
    expect(proposal.summary).toContain('Chị Lan');
    expect(proposal.params.title).toBe('Chị Lan');
  });

  it('builds a complete_event proposal with amount and song count', () => {
    const proposal = buildProposal('complete_event', {projectId: 'p1', eventId: 'e1', amount: 500, songCount: 12, recordingBy: 'Duy Anh', type: 'solo'});
    expect(proposal.eventId).toBe('e1');
    expect(proposal.summary).toContain('500k');
    expect(proposal.summary).toContain('12 bài');
  });

  it('builds a save_payroll proposal', () => {
    const proposal = buildProposal('save_payroll', {projectId: 'p1', monthKey: '2026-10', name: 'Duy'});
    expect(proposal.kind).toBe('save_payroll');
    expect(proposal.summary).toContain('2026-10');
    expect(proposal.summary).toContain('Duy');
  });

  it('scopes tools by mode', () => {
    const schedule = toolsForMode('schedule').map(tool => tool.function.name);
    expect(schedule).toContain('create_event');
    expect(schedule).toContain('edit_event');
    expect(schedule).toContain('find_events');
    expect(schedule).not.toContain('save_payroll');

    const payroll = toolsForMode('payroll').map(tool => tool.function.name);
    expect(payroll).toContain('save_payroll');
    expect(payroll).toContain('get_payroll');
    expect(payroll).not.toContain('create_event');
  });

  it('exposes the same schedule fields as the create form', () => {
    const proposal = buildProposal('create_event', {projectId: '_common', title: 'Chị Lan', phoneNumber: '0901234567', startsAt: '2026-10-06T08:00:00.000Z'});
    const keys = (proposal.fields ?? []).map(field => field.key);
    expect(keys).toEqual(['title', 'phoneNumber', 'startsAt', 'description']);
    const startField = (proposal.fields ?? []).find(field => field.key === 'startsAt');
    expect(startField?.type).toBe('datetime');
    expect(startField?.value).toMatch(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
  });

  it('exposes payroll fields on save_payroll', () => {
    const proposal = buildProposal('save_payroll', {projectId: 'p1', monthKey: '2026-10', name: 'Duy Anh', commissionPercent: 30});
    const keys = (proposal.fields ?? []).map(field => field.key);
    expect(keys).toEqual(['name', 'monthKey', 'commissionPercent', 'baseSalary', 'errors', 'advance', 'absenceDays']);
  });
});
