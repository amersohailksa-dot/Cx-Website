import fs from 'fs';
import path from 'path';
import {
  AdminApproval,
  ATPCode,
  ATPSubType,
  AuditLogEntry,
  BuildingArea,
  CASActivity,
  Checklist,
  DashboardMetrics,
  DisciplineType,
  EquipmentItem,
  NotificationItem,
  Project,
  TaskAssignment,
  TaskStatus,
  TestExecution,
  User,
  UserRole,
} from '../src/types.js';
import { hashPassword } from './crypto.js';
import { MEP_EQUIPMENT_LEGEND } from './mepLegend.js';
import { realtimeHub } from './realtime.js';

interface DatabaseSchema {
  users: User[];
  userCredentials: Record<string, string>; // userId -> password_hash
  activeSessions?: Record<string, { userId: string; createdAt: number }>;
  projects: Project[];
  buildings: BuildingArea[];
  equipment: EquipmentItem[];
  casActivities: CASActivity[];
  checklists: Checklist[];
  assignments: TaskAssignment[];
  executions: TestExecution[];
  approvals: AdminApproval[];
  notifications: NotificationItem[];
  auditLog: AuditLogEntry[];
}

const DATA_DIR = path.join(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'mep_database.json');

class DatabaseService {
  private db: DatabaseSchema = {
    users: [],
    userCredentials: {},
    projects: [],
    buildings: [],
    equipment: [],
    casActivities: [],
    checklists: [],
    assignments: [],
    executions: [],
    approvals: [],
    notifications: [],
    auditLog: [],
  };

  // In-memory active tokens for session authentication
  private activeSessions: Map<string, { userId: string; createdAt: number }> = new Map();

  constructor() {
    this.init();
  }

  private init() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        this.db = JSON.parse(raw);
        this.migrateToKAFD();
        this.repairAssignmentsAndNotifications();
        console.log(`[DB] Loaded ${this.db.equipment.length} equipment units, ${this.db.casActivities.length} CAS activities.`);
      } else {
        console.log('[DB] Seeding new MEP Commissioning database...');
        this.seedInitialDatabase();
        this.repairAssignmentsAndNotifications();
        this.persist();
      }
    } catch (err) {
      console.error('[DB] Error initializing database:', err);
      this.seedInitialDatabase();
      this.repairAssignmentsAndNotifications();
      this.persist();
    }
  }

  private repairAssignmentsAndNotifications() {
    let changed = false;

    // Ensure activeSessions map is hydrated from db
    if (!this.db.activeSessions) {
      this.db.activeSessions = {};
      changed = true;
    } else {
      for (const [token, session] of Object.entries(this.db.activeSessions)) {
        this.activeSessions.set(token, session);
      }
    }

    // Repair all assignments
    for (const asg of this.db.assignments) {
      const eq = this.db.equipment.find((e) => e.id === asg.equipmentId);
      const user = this.db.users.find((u) => u.id === asg.assignedToUserId);
      const chk = this.db.checklists.find((c) => c.id === asg.checklistId);

      if (!asg.equipmentTag || asg.equipmentTag === 'undefined' || asg.equipmentTag.trim() === '') {
        asg.equipmentTag = eq?.tag || 'MEP-EQ';
        changed = true;
      }
      if (!asg.equipmentName || asg.equipmentName === 'undefined' || asg.equipmentName.trim() === '') {
        asg.equipmentName = eq?.name || 'MEP Equipment Unit';
        changed = true;
      }
      if (!asg.assignedToName || asg.assignedToName === 'undefined' || asg.assignedToName.trim() === '') {
        asg.assignedToName = user?.fullName || 'Assigned Technician';
        changed = true;
      }
      if (!asg.checklistTitle || asg.checklistTitle === 'undefined' || asg.checklistTitle.trim() === '') {
        asg.checklistTitle = chk?.title || `${asg.atpCode} Commissioning Checklist`;
        changed = true;
      }
      if (!asg.taskTitle || asg.taskTitle === 'undefined' || asg.taskTitle.trim() === '') {
        asg.taskTitle = `${asg.equipmentTag} - ${asg.atpCode} Commissioning Test`;
        changed = true;
      }
      if (!asg.instructions || asg.instructions.trim() === '' || asg.instructions === 'undefined' || asg.instructions.includes('undefined')) {
        asg.instructions = `Perform complete ${asg.atpCode} field verification on ${asg.equipmentTag} (${asg.equipmentName}). Ensure compliance with engineering drawings, record measured operational parameters, verify all checklist criteria, and capture minimum 3 clear site photos.`;
        changed = true;
      }
      if (!asg.buildingName || asg.buildingName === 'undefined') {
        asg.buildingName = 'KAFD Building';
        changed = true;
      }
      if (!asg.projectName || asg.projectName === 'undefined') {
        asg.projectName = 'KAFD';
        changed = true;
      }
      if (!asg.status) {
        asg.status = 'Assigned';
        changed = true;
      }
    }

    // Enrich all equipment items with buildingName, floor, typeName, and atpPhases
    for (const eq of this.db.equipment) {
      if (!eq.buildingName || eq.buildingName === 'undefined') {
        eq.buildingName = 'KAFD Commercial Tower';
        changed = true;
      }
      if (!eq.floor || eq.floor === 'undefined') {
        const floorMatch = eq.location?.match(/(?:Level|Floor|Zone)\s*\d+/i);
        eq.floor = floorMatch ? floorMatch[0] : 'Level 2';
        changed = true;
      }
      if (!eq.typeName || eq.typeName === 'undefined') {
        eq.typeName = eq.name ? eq.name.replace(/\s*#\d+$/, '') : 'MEP Unit';
        changed = true;
      }
      if (!eq.atpPhases || eq.atpPhases.length === 0) {
        eq.atpPhases = ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
        changed = true;
      }
    }

    // Repair executions
    for (const exec of this.db.executions) {
      const asg = this.db.assignments.find((a) => a.id === exec.assignmentId);
      if (!exec.equipmentTag || exec.equipmentTag === 'undefined') {
        exec.equipmentTag = asg?.equipmentTag || 'MEP-EQ';
        changed = true;
      }
    }

    // Clean up notifications that had 'undefined'
    for (const n of this.db.notifications) {
      if (n.title.includes('undefined')) {
        n.title = n.title.replace(/undefined/g, 'AHU-001');
        changed = true;
      }
      if (n.message.includes('undefined')) {
        n.message = n.message.replace(/undefined/g, 'AHU-001');
        changed = true;
      }
    }

    if (changed) {
      this.persist();
    }
  }

  private migrateToKAFD() {
    let changed = false;

    // 1. Ensure KAFD project as primary
    const defaultProj = this.db.projects.find((p) => p.id === 'prj-01' || p.code === 'BAN-CX-01' || p.name.includes('Burj Al-Noor'));
    if (defaultProj) {
      defaultProj.name = 'KAFD';
      defaultProj.code = 'KAFD';
      defaultProj.description = 'King Abdullah Financial District (KAFD) MEP Testing & Commissioning';
      defaultProj.client = 'KAFD Development & Management Company';
      defaultProj.location = 'King Abdullah Financial District, Riyadh';
      defaultProj.leadCommissioningAgent = defaultProj.leadCommissioningAgent || 'Amersohail';
      changed = true;
    } else if (this.db.projects.length === 0) {
      this.db.projects.push({
        id: 'prj-01',
        name: 'KAFD',
        code: 'KAFD',
        description: 'King Abdullah Financial District (KAFD) MEP Testing & Commissioning',
        client: 'KAFD Development & Management Company',
        location: 'King Abdullah Financial District, Riyadh',
        status: 'Active',
        archived: false,
        startDate: '2026-01-10',
        targetCompletionDate: '2026-12-30',
        leadCommissioningAgent: 'Amersohail',
        createdAt: new Date().toISOString(),
      });
      changed = true;
    }

    // 2. Ensure Single Building for KAFD (No separate buildings. only one building)
    const kafdProjId = defaultProj ? defaultProj.id : 'prj-01';
    const kafdBuildings = this.db.buildings.filter((b) => b.projectId === kafdProjId);
    if (kafdBuildings.length !== 1 || kafdBuildings[0].name !== 'KAFD Building') {
      this.db.buildings = this.db.buildings.filter((b) => b.projectId !== kafdProjId);
      this.db.buildings.push({
        id: 'bld-01',
        projectId: kafdProjId,
        name: 'KAFD Building',
        code: 'KAFD-BLD',
        floorCount: 45,
      });

      // Consolidate all equipment and CAS for KAFD to single building
      this.db.equipment.filter((e) => e.projectId === kafdProjId).forEach((e, idx) => {
        e.buildingId = 'bld-01';
        e.location = `KAFD Building, Zone ${(idx % 4) + 1}`;
      });
      this.db.casActivities.filter((c) => c.projectId === kafdProjId).forEach((c) => {
        c.buildingName = 'KAFD Building';
      });
      this.db.assignments.filter((a) => a.projectId === kafdProjId).forEach((a) => {
        a.projectName = 'KAFD';
        a.buildingId = 'bld-01';
        a.buildingName = 'KAFD Building';
      });
      changed = true;
    }

    // 3. Ensure Projects for multi-project isolation (Every project has separate teams & equipment)
    if (!this.db.projects.find((p) => p.id === 'prj-02')) {
      this.db.projects.push({
        id: 'prj-02',
        name: 'Riyadh Metro Line 3 Depot',
        code: 'RML3',
        description: 'Critical Rail Depot & Operations Systems Testing and Commissioning',
        client: 'Royal Commission for Riyadh City (RCRC)',
        location: 'Western Depot Complex, Riyadh',
        status: 'Active',
        archived: false,
        startDate: '2026-02-01',
        targetCompletionDate: '2026-11-30',
        leadCommissioningAgent: 'Amersohail',
        createdAt: new Date().toISOString(),
      });
      changed = true;
    }

    if (!this.db.projects.find((p) => p.id === 'prj-03')) {
      this.db.projects.push({
        id: 'prj-03',
        name: 'Red Sea Luxury Resort Island 4',
        code: 'RSIR',
        description: 'Ultra-Luxury Island Hospitality & Desalination Infrastructure Cx',
        client: 'Red Sea Global',
        location: 'Shura Island, Red Sea',
        status: 'Active',
        archived: false,
        startDate: '2026-03-15',
        targetCompletionDate: '2027-04-30',
        leadCommissioningAgent: 'Amersohail',
        createdAt: new Date().toISOString(),
      });
      changed = true;
    }

    // Ensure buildings for secondary projects
    if (!this.db.buildings.find((b) => b.projectId === 'prj-02')) {
      this.db.buildings.push({
        id: 'bld-02',
        projectId: 'prj-02',
        name: 'Metro Depot Control Center',
        code: 'RML3-DCC',
        floorCount: 5,
      });
      changed = true;
    }
    if (!this.db.buildings.find((b) => b.projectId === 'prj-03')) {
      this.db.buildings.push({
        id: 'bld-03',
        projectId: 'prj-03',
        name: 'Red Sea Central Pavilion',
        code: 'RSIR-CP',
        floorCount: 3,
      });
      changed = true;
    }

    // 4. Ensure separate equipment and CAS activities for Project 2 (Riyadh Metro)
    if (this.db.equipment.filter((e) => e.projectId === 'prj-02').length === 0) {
      const metroEqUnits: Array<{
        tag: string;
        name: string;
        discipline: DisciplineType;
        system: string;
        phases: ATPCode[];
      }> = [
        { tag: 'TR-METRO-01', name: '13.8kV/415V Traction Auxiliary Transformer', discipline: 'Electrical', system: 'High Voltage Power', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'UPS-METRO-01', name: '400kVA Signaling Critical UPS System', discipline: 'Electrical', system: 'Emergency Power', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'GEN-METRO-01', name: '1500kVA Standby Diesel Generator', discipline: 'Electrical', system: 'Emergency Power', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-05'] },
        { tag: 'FAN-TUNNEL-01', name: 'Emergency Tunnel Jet Ventilation Fan', discipline: 'Mechanical', system: 'Smoke & Ventilation', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'] },
        { tag: 'AHU-DEPOT-01', name: 'Depot Operations AHU Unit #1', discipline: 'Mechanical', system: 'HVAC Air Handling', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'CH-DEPOT-01', name: '450TR Air-Cooled Screw Chiller', discipline: 'Mechanical', system: 'Chilled Water Plant', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04'] },
        { tag: 'PUMP-CHW-01', name: 'Primary Chilled Water Circulation Pump', discipline: 'Mechanical', system: 'Chilled Water Plant', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'BMS-METRO-01', name: 'Depot SCADA / BMS Automation Server', discipline: 'ICT', system: 'Building Management', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'] },
        { tag: 'FACP-METRO-01', name: 'Main Addressable Fire Alarm Control Panel', discipline: 'ICT', system: 'Fire & Life Safety', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'] },
        { tag: 'CCTV-METRO-01', name: 'Platform Surveillance Video Matrix Server', discipline: 'ICT', system: 'Security & Access', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
      ];

      for (const m of metroEqUnits) {
        const eqId = `eq-metro-${m.tag.toLowerCase()}`;
        this.db.equipment.push({
          id: eqId,
          projectId: 'prj-02',
          projectName: 'Riyadh Metro Line 3 Depot',
          buildingId: 'bld-02',
          buildingName: 'Metro Depot Control Center',
          equipmentTypeId: 'eq-type-metro',
          discipline: m.discipline,
          system: m.system,
          tag: m.tag,
          name: m.name,
          serialNumber: `SN-RML3-${m.tag}`,
          location: 'Western Depot Yard, Zone 1',
          status: 'Planned',
          atpPhases: m.phases,
          createdAt: new Date().toISOString(),
        });

        for (const phase of m.phases) {
          this.db.casActivities.push({
            id: `cas-${this.db.casActivities.length + 1}`,
            activityNumber: `CAS#${this.db.casActivities.length + 1}`,
            projectId: 'prj-02',
            equipmentId: eqId,
            equipmentTag: m.tag,
            equipmentName: m.name,
            discipline: m.discipline,
            system: m.system,
            buildingName: 'Metro Depot Control Center',
            atpCode: phase,
            atpSubType: null,
            phaseName: `${phase} Commissioning Test`,
            description: `${phase} test for ${m.name} (${m.tag})`,
            plannedDate: '2026-10-15',
            plannedStartDate: '2026-10-15',
            plannedFinishDate: '2026-10-18',
            status: 'Planned',
            createdAt: new Date().toISOString(),
          });
        }
      }
      changed = true;
    }

    // 5. Ensure separate equipment and CAS activities for Project 3 (Red Sea Resort)
    if (this.db.equipment.filter((e) => e.projectId === 'prj-03').length === 0) {
      const redSeaEqUnits: Array<{
        tag: string;
        name: string;
        discipline: DisciplineType;
        system: string;
        phases: ATPCode[];
      }> = [
        { tag: 'RO-DESAL-01', name: 'Seawater Reverse Osmosis Desalination Unit', discipline: 'Mechanical', system: 'Water Treatment', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04'] },
        { tag: 'CH-RESORT-01', name: 'Magnetic Bearing Water-Cooled Chiller', discipline: 'Mechanical', system: 'Central Chiller Plant', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'AHU-VILLA-01', name: 'Presidential Water Villa DOAS Fresh Air AHU', discipline: 'Mechanical', system: 'HVAC Air Distribution', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'SWGR-RESORT-01', name: '13.8kV SF6 Gas Insulated Switchgear', discipline: 'Electrical', system: 'Primary Medium Voltage', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-05'] },
        { tag: 'GEN-ISLAND-01', name: 'Biofuel Prime Power Generator #1', discipline: 'Electrical', system: 'Clean Microgrid', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-05'] },
        { tag: 'VRF-SPA-01', name: 'Ayurvedic Spa Heat Recovery VRF System', discipline: 'Mechanical', system: 'Refrigerant Air Conditioning', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
        { tag: 'BMS-RESORT-01', name: 'Smart Island Automation & Energy IoT Controller', discipline: 'ICT', system: 'Smart BMS', phases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'] },
        { tag: 'SOLAR-INV-01', name: '1MW Solar Photovoltaic Central Inverter', discipline: 'Electrical', system: 'Renewable Solar', phases: ['ATP-01', 'ATP-02', 'ATP-03'] },
      ];

      for (const r of redSeaEqUnits) {
        const eqId = `eq-rsir-${r.tag.toLowerCase()}`;
        this.db.equipment.push({
          id: eqId,
          projectId: 'prj-03',
          projectName: 'Red Sea Luxury Resort Island 4',
          buildingId: 'bld-03',
          buildingName: 'Red Sea Central Pavilion',
          equipmentTypeId: 'eq-type-resort',
          discipline: r.discipline,
          system: r.system,
          tag: r.tag,
          name: r.name,
          serialNumber: `SN-RSIR-${r.tag}`,
          location: 'Island Utility Core, Sector A',
          status: 'Planned',
          atpPhases: r.phases,
          createdAt: new Date().toISOString(),
        });

        for (const phase of r.phases) {
          this.db.casActivities.push({
            id: `cas-${this.db.casActivities.length + 1}`,
            activityNumber: `CAS#${this.db.casActivities.length + 1}`,
            projectId: 'prj-03',
            equipmentId: eqId,
            equipmentTag: r.tag,
            equipmentName: r.name,
            discipline: r.discipline,
            system: r.system,
            buildingName: 'Red Sea Central Pavilion',
            atpCode: phase,
            atpSubType: null,
            phaseName: `${phase} Commissioning Test`,
            description: `${phase} test for ${r.name} (${r.tag})`,
            plannedDate: '2026-11-01',
            plannedStartDate: '2026-11-01',
            plannedFinishDate: '2026-11-04',
            status: 'Planned',
            createdAt: new Date().toISOString(),
          });
        }
      }
      changed = true;
    }

    // 6. Ensure all CAS activities have activityNumber formatted as CAS#<N>
    this.db.casActivities.forEach((cas, idx) => {
      if (!cas.activityNumber || !cas.activityNumber.startsWith('CAS#')) {
        cas.activityNumber = `CAS#${idx + 1}`;
        changed = true;
      }
    });

    // 7. Ensure team members have project assignments for project/team isolation
    const admin = this.db.users.find((u) => u.role === 'admin');
    if (admin && (!admin.projectIds || admin.projectIds.length === 0)) {
      admin.projectIds = ['prj-01', 'prj-02', 'prj-03'];
      changed = true;
    }

    const tech1 = this.db.users.find((u) => u.id === 'usr-tech-01');
    if (tech1) {
      tech1.projectIds = ['prj-01'];
      tech1.primaryProjectId = 'prj-01';
      changed = true;
    }

    const tech2 = this.db.users.find((u) => u.id === 'usr-tech-02');
    if (tech2) {
      tech2.projectIds = ['prj-01'];
      tech2.primaryProjectId = 'prj-01';
      changed = true;
    }

    const tech3 = this.db.users.find((u) => u.id === 'usr-tech-03');
    if (tech3) {
      tech3.projectIds = ['prj-01'];
      tech3.primaryProjectId = 'prj-01';
      changed = true;
    }

    // Add dedicated technicians for Riyadh Metro and Red Sea if not present
    if (!this.db.users.find((u) => u.id === 'usr-tech-04')) {
      const tech4: User = {
        id: 'usr-tech-04',
        email: 'fahad.metro@mepcx.com',
        username: 'fahad.metro',
        fullName: 'Fahad Al-Shehri (Metro Rail Cx Tech)',
        role: 'team_member',
        discipline: 'Mechanical',
        active: true,
        phone: '+966 50 889 1234',
        projectIds: ['prj-02'],
        primaryProjectId: 'prj-02',
        createdAt: new Date().toISOString(),
      };
      this.db.users.push(tech4);
      this.db.userCredentials[tech4.id] = hashPassword('Fahad@2026');
      changed = true;
    }

    if (!this.db.users.find((u) => u.id === 'usr-tech-04b')) {
      const tech4b: User = {
        id: 'usr-tech-04b',
        email: 'tariq.metro@mepcx.com',
        username: 'tariq.metro',
        fullName: 'Tariq Al-Otaibi (Metro Traction & Electrical Eng)',
        role: 'team_member',
        discipline: 'Electrical',
        active: true,
        phone: '+966 54 332 7890',
        projectIds: ['prj-02'],
        primaryProjectId: 'prj-02',
        createdAt: new Date().toISOString(),
      };
      this.db.users.push(tech4b);
      this.db.userCredentials[tech4b.id] = hashPassword('Tariq@2026');
      changed = true;
    }

    if (!this.db.users.find((u) => u.id === 'usr-tech-05')) {
      const tech5: User = {
        id: 'usr-tech-05',
        email: 'sultan.redsea@mepcx.com',
        username: 'sultan.redsea',
        fullName: 'Sultan Al-Ghamdi (Red Sea Electrical Lead)',
        role: 'team_member',
        discipline: 'Electrical',
        active: true,
        phone: '+966 55 991 5678',
        projectIds: ['prj-03'],
        primaryProjectId: 'prj-03',
        createdAt: new Date().toISOString(),
      };
      this.db.users.push(tech5);
      this.db.userCredentials[tech5.id] = hashPassword('Sultan@2026');
      changed = true;
    }

    if (!this.db.users.find((u) => u.id === 'usr-tech-05b')) {
      const tech5b: User = {
        id: 'usr-tech-05b',
        email: 'youssef.redsea@mepcx.com',
        username: 'youssef.redsea',
        fullName: 'Youssef Kamel (Red Sea HVAC & Desalination Lead)',
        role: 'team_member',
        discipline: 'Mechanical',
        active: true,
        phone: '+966 56 123 4455',
        projectIds: ['prj-03'],
        primaryProjectId: 'prj-03',
        createdAt: new Date().toISOString(),
      };
      this.db.users.push(tech5b);
      this.db.userCredentials[tech5b.id] = hashPassword('Youssef@2026');
      changed = true;
    }

    if (changed) {
      this.persist();
    }
  }

  public persist() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), 'utf-8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('[DB] Persist error:', err);
    }
  }

  private seedInitialDatabase() {
    const now = new Date().toISOString();

    // 1. Seed Administrator and Team Members
    // Primary Administrator: Amersohail
    const adminUser: User = {
      id: 'usr-admin-01',
      email: 'amersohail@mepcx.com',
      username: 'amersohail',
      fullName: 'Amersohail (Commissioning Manager)',
      role: 'admin',
      discipline: 'All',
      active: true,
      phone: '+971 50 123 4567',
      createdAt: now,
    };

    const tech1: User = {
      id: 'usr-tech-01',
      email: 'rashid.cx@mepcx.com',
      username: 'rashid.cx',
      fullName: 'Rashid Al-Mansoor (Mechanical Cx Lead)',
      role: 'team_member',
      discipline: 'Mechanical',
      active: true,
      phone: '+971 52 234 5678',
      createdAt: now,
    };

    const tech2: User = {
      id: 'usr-tech-02',
      email: 'tariq.elec@mepcx.com',
      username: 'tariq.elec',
      fullName: 'Tariq Mahmoud (Electrical Testing Eng.)',
      role: 'team_member',
      discipline: 'Electrical',
      active: true,
      phone: '+971 55 345 6789',
      createdAt: now,
    };

    const tech3: User = {
      id: 'usr-tech-03',
      email: 'david.ict@mepcx.com',
      username: 'david.ict',
      fullName: 'David Chen (ICT & Systems Specialist)',
      role: 'team_member',
      discipline: 'ICT',
      active: true,
      phone: '+971 54 456 7890',
      createdAt: now,
    };

    this.db.users = [adminUser, tech1, tech2, tech3];
    this.db.userCredentials[adminUser.id] = hashPassword('Amersohail@2026');
    this.db.userCredentials[tech1.id] = hashPassword('Rashid@2026');
    this.db.userCredentials[tech2.id] = hashPassword('Tariq@2026');
    this.db.userCredentials[tech3.id] = hashPassword('David@2026');

    // 2. Seed Project
    const project: Project = {
      id: 'prj-01',
      name: 'KAFD',
      code: 'KAFD',
      description: 'King Abdullah Financial District (KAFD) MEP Testing & Commissioning',
      client: 'KAFD Development & Management Company',
      location: 'King Abdullah Financial District, Riyadh',
      status: 'Active',
      archived: false,
      startDate: '2026-01-10',
      targetCompletionDate: '2026-12-30',
      leadCommissioningAgent: 'Amersohail',
      createdAt: now,
    };
    this.db.projects = [project];

    // 3. Single Building (No separate buildings. only one building)
    const buildings: BuildingArea[] = [
      { id: 'bld-01', projectId: project.id, name: 'KAFD Building', code: 'KAFD-BLD', floorCount: 45 },
    ];
    this.db.buildings = buildings;

    // 4. Seed 70 Equipment Types & 844 Units
    const allUnits: EquipmentItem[] = [];
    const allCAS: CASActivity[] = [];

    let totalCreatedUnits = 0;

    for (const eqType of MEP_EQUIPMENT_LEGEND) {
      const qty = eqType.defaultQuantity;

      for (let i = 1; i <= qty; i++) {
        totalCreatedUnits++;
        const padLen = qty >= 100 ? 3 : qty >= 10 ? 3 : 3;
        const numStr = String(i).padStart(padLen, '0');
        const tag = `${eqType.codePrefix}-${numStr}`;

        // Only one building: KAFD Building
        const bld = buildings[0];

        const unitId = `eq-unit-${totalCreatedUnits}`;
        const unit: EquipmentItem = {
          id: unitId,
          projectId: project.id,
          buildingId: bld.id,
          equipmentTypeId: eqType.id,
          tag,
          name: `${eqType.name} #${numStr}`,
          serialNumber: `SN-2026-${eqType.codePrefix}-${numStr}`,
          discipline: eqType.discipline,
          system: eqType.system,
          location: `KAFD Building, Zone ${((i % 4) + 1)}`,
          status: 'Planned',
          createdAt: now,
        };
        allUnits.push(unit);

        // Generate planned CAS activities according to legend test phases
        // IAT - ATP-01
        // Pre-Cx - ATP-02
        // Cx / TAB - ATP-03 (split into Cx and TAB if "Cx, TAB")
        // Interface - ATP-04
        // Cause & Effect / IST - ATP-05
        for (const phase of eqType.phases) {
          if (phase === 'Cx, TAB') {
            // Produces TWO ATP-03 activities: one Cx, one TAB
            allCAS.push({
              id: `cas-${allCAS.length + 1}`,
              projectId: project.id,
              equipmentId: unit.id,
              equipmentTag: unit.tag,
              equipmentName: unit.name,
              discipline: unit.discipline,
              system: unit.system,
              buildingName: bld.name,
              atpCode: 'ATP-03',
              atpSubType: 'Cx',
              phaseName: 'Functional Testing (Cx)',
              plannedDate: '2026-10-15',
              status: 'Planned',
              createdAt: now,
            });

            allCAS.push({
              id: `cas-${allCAS.length + 1}`,
              projectId: project.id,
              equipmentId: unit.id,
              equipmentTag: unit.tag,
              equipmentName: unit.name,
              discipline: unit.discipline,
              system: unit.system,
              buildingName: bld.name,
              atpCode: 'ATP-03',
              atpSubType: 'TAB',
              phaseName: 'Testing, Adjusting & Balancing (TAB)',
              plannedDate: '2026-10-20',
              status: 'Planned',
              createdAt: now,
            });
          } else if (phase === 'IAT') {
            allCAS.push({
              id: `cas-${allCAS.length + 1}`,
              projectId: project.id,
              equipmentId: unit.id,
              equipmentTag: unit.tag,
              equipmentName: unit.name,
              discipline: unit.discipline,
              system: unit.system,
              buildingName: bld.name,
              atpCode: 'ATP-01',
              atpSubType: null,
              phaseName: 'Installation Acceptance Test (IAT)',
              plannedDate: '2026-08-15',
              status: 'Planned',
              createdAt: now,
            });
          } else if (phase === 'Pre-Cx') {
            allCAS.push({
              id: `cas-${allCAS.length + 1}`,
              projectId: project.id,
              equipmentId: unit.id,
              equipmentTag: unit.tag,
              equipmentName: unit.name,
              discipline: unit.discipline,
              system: unit.system,
              buildingName: bld.name,
              atpCode: 'ATP-02',
              atpSubType: null,
              phaseName: 'Pre-Commissioning Static & Energization (Pre-Cx)',
              plannedDate: '2026-09-01',
              status: 'Planned',
              createdAt: now,
            });
          } else if (phase === 'Interface') {
            allCAS.push({
              id: `cas-${allCAS.length + 1}`,
              projectId: project.id,
              equipmentId: unit.id,
              equipmentTag: unit.tag,
              equipmentName: unit.name,
              discipline: unit.discipline,
              system: unit.system,
              buildingName: bld.name,
              atpCode: 'ATP-04',
              atpSubType: null,
              phaseName: 'Inter-System Interface Integration (ATP-04)',
              plannedDate: '2026-11-05',
              status: 'Planned',
              createdAt: now,
            });
          } else if (phase === 'Cause & Effect / IST') {
            allCAS.push({
              id: `cas-${allCAS.length + 1}`,
              projectId: project.id,
              equipmentId: unit.id,
              equipmentTag: unit.tag,
              equipmentName: unit.name,
              discipline: unit.discipline,
              system: unit.system,
              buildingName: bld.name,
              atpCode: 'ATP-05',
              atpSubType: null,
              phaseName: 'Integrated Systems Testing & Cause & Effect Matrix (IST)',
              plannedDate: '2026-11-25',
              status: 'Planned',
              createdAt: now,
            });
          }
        }
      }
    }

    this.db.equipment = allUnits;
    this.db.casActivities = allCAS;

    console.log(`[DB] Created ${allUnits.length} equipment units (844 expected).`);
    console.log(`[DB] Created ${allCAS.length} planned CAS activities (~4,200 expected).`);

    // 5. Seed Digital Checklists for each ATP
    this.seedStandardChecklists();

    // 6. Seed Sample Initial Active Assignments and Submissions for Immediate Realistic Preview
    this.seedSampleOperationalData(adminUser, tech1, tech2, tech3);
  }

  private seedStandardChecklists() {
    const now = new Date().toISOString();
    const checklists: Checklist[] = [
      {
        id: 'chk-atp-01',
        code: 'CHK-ATP01-GEN',
        title: 'ATP-01 Installation Acceptance Verification Checklist',
        discipline: 'Mechanical',
        atpCode: 'ATP-01',
        equipmentTypeName: 'General Mechanical & Electrical',
        revision: 'Rev 1.0',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-01-1',
            itemNo: 1,
            section: 'Physical Mounting & Alignment',
            description: 'Equipment installed on vibration isolators / inertia base per approved submittal',
            acceptanceCriteria: 'Firmly anchored, zero deflection beyond structural limits',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-01-2',
            itemNo: 2,
            section: 'Piping & Duct Connections',
            description: 'Flexible connectors installed, alignment verified, service clearance confirmed (min 900mm)',
            acceptanceCriteria: 'Unrestricted service access doors fully operable',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-01-3',
            itemNo: 3,
            section: 'Electrical Grounding & Power Termination',
            description: 'Verify bonding to main earthing busbar and measure continuity resistance',
            acceptanceCriteria: 'Earth bond resistance <= 0.5 Ohms',
            responseType: 'both',
            unit: 'Ohms',
            minValue: 0,
            maxValue: 0.5,
            required: true,
          },
          {
            id: 'it-01-4',
            itemNo: 4,
            section: 'Nameplate & Tag Verification',
            description: 'Equipment stainless steel engraved tag matches IFC drawings and schedule exactly',
            acceptanceCriteria: 'Clear, legible, riveted or brass-wire tagged',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-02',
        code: 'CHK-ATP02-PRECX',
        title: 'ATP-02 Pre-Commissioning Static Checks & Energization',
        discipline: 'Mechanical',
        atpCode: 'ATP-02',
        equipmentTypeName: 'Air Distribution & Pumps',
        revision: 'Rev 1.2',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-02-1',
            itemNo: 1,
            section: 'Pre-Start Mechanical Checks',
            description: 'Motor and fan bearings greased; impellers rotate freely by hand without rub or scrape',
            acceptanceCriteria: 'Smooth 360-degree free rotation',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-02-2',
            itemNo: 2,
            section: 'Electrical Insulation Resistance',
            description: 'Phase-to-Phase & Phase-to-Earth 1000V Megger Test prior to first energization',
            acceptanceCriteria: 'Insulation resistance > 50 Megohms',
            responseType: 'both',
            unit: 'MΩ',
            minValue: 50,
            maxValue: 9999,
            required: true,
          },
          {
            id: 'it-02-3',
            itemNo: 3,
            section: 'Rotation Direction',
            description: 'Bump test motor to verify correct rotation arrow on impeller casing',
            acceptanceCriteria: 'Rotates exactly in designated arrow direction',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-02-4',
            itemNo: 4,
            section: 'Safety Interlocks & Overload Protection',
            description: 'Verify thermal overload trip setting matches motor full load amps (FLA)',
            acceptanceCriteria: 'Trip set accurately to nameplate FLA',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-03-cx',
        code: 'CHK-ATP03-CX',
        title: 'ATP-03 Commissioning Functional Performance Test (Cx)',
        discipline: 'Mechanical',
        atpCode: 'ATP-03',
        atpSubType: 'Cx',
        equipmentTypeName: 'AHU, FCU & Ventilation',
        revision: 'Rev 2.0',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-03-cx-1',
            itemNo: 1,
            section: 'Operational Parameters',
            description: 'Continuous running for 4 hours; measure motor operating current on L1, L2, L3',
            acceptanceCriteria: 'Operating current within 95% of motor nameplate rated amps',
            responseType: 'both',
            unit: 'Amperes',
            minValue: 10,
            maxValue: 45,
            required: true,
          },
          {
            id: 'it-03-cx-2',
            itemNo: 2,
            section: 'Temperature Delta',
            description: 'Measure entering and leaving chilled water temperature across cooling coil',
            acceptanceCriteria: 'Temperature delta between 5.5°C and 7.2°C at design flow',
            responseType: 'both',
            unit: '°C',
            minValue: 5.5,
            maxValue: 7.5,
            required: true,
          },
          {
            id: 'it-03-cx-3',
            itemNo: 3,
            section: 'Vibration Analysis',
            description: 'Triaxial vibration velocity measurement on motor drive end and non-drive end',
            acceptanceCriteria: 'Overall RMS vibration <= 2.8 mm/s per ISO 10816-3',
            responseType: 'both',
            unit: 'mm/s',
            minValue: 0,
            maxValue: 2.8,
            required: true,
          },
          {
            id: 'it-03-cx-4',
            itemNo: 4,
            section: 'Controls & Modulating Actuators',
            description: 'Command cooling valve from 0% to 100% via DDC; verify stroke response time',
            acceptanceCriteria: 'Smooth full modulation without hunting or binding',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-03-tab',
        code: 'CHK-ATP03-TAB',
        title: 'ATP-03 Testing, Adjusting & Balancing Protocol (TAB)',
        discipline: 'Mechanical',
        atpCode: 'ATP-03',
        atpSubType: 'TAB',
        equipmentTypeName: 'Air Distribution & Hydronic Systems',
        revision: 'Rev 1.5',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-03-tab-1',
            itemNo: 1,
            section: 'Airflow Measurement',
            description: 'Traverse supply duct using calibrated pitot tube / hot-wire anemometer to determine total airflow',
            acceptanceCriteria: 'Measured airflow within -5% to +10% of design CFM/L/s',
            responseType: 'both',
            unit: 'CFM',
            minValue: 1800,
            maxValue: 2200,
            required: true,
          },
          {
            id: 'it-03-tab-2',
            itemNo: 2,
            section: 'External Static Pressure',
            description: 'Measure total external static pressure (ESP) across fan inlet and outlet',
            acceptanceCriteria: 'Static pressure within +/- 10% of design Pascals',
            responseType: 'both',
            unit: 'Pa',
            minValue: 250,
            maxValue: 380,
            required: true,
          },
          {
            id: 'it-03-tab-3',
            itemNo: 3,
            section: 'Hydronic Flow Rate',
            description: 'Measure differential pressure across calibrated double regulating valve (DRV)',
            acceptanceCriteria: 'Water flow rate balanced within +/- 10% of design GPM/L/s',
            responseType: 'both',
            unit: 'L/s',
            minValue: 4.5,
            maxValue: 5.5,
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-04',
        code: 'CHK-ATP04-INT',
        title: 'ATP-04 Sub-System Interface Verification (BMS, Fire, Power)',
        discipline: 'ICT',
        atpCode: 'ATP-04',
        equipmentTypeName: 'BMS, Fire Alarm, Electrical Panels',
        revision: 'Rev 1.1',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-04-1',
            itemNo: 1,
            section: 'BMS High-Level Interface (BACnet/Modbus)',
            description: 'Verify digital input status (Run/Trip/Auto) mirrors exact physical state in BMS graphics',
            acceptanceCriteria: 'Telemetry update received within 2 seconds',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-04-2',
            itemNo: 2,
            section: 'Fire Alarm Shut-Off Interlock',
            description: 'Trigger fire alarm monitor module; verify immediate hardwired stop signal to VFD/starter',
            acceptanceCriteria: 'Fan de-energizes within 3 seconds',
            responseType: 'both',
            unit: 'Seconds',
            minValue: 0,
            maxValue: 3,
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-05',
        code: 'CHK-ATP05-IST',
        title: 'ATP-05 Integrated Systems Testing & Cause & Effect Matrix',
        discipline: 'ICT',
        atpCode: 'ATP-05',
        equipmentTypeName: 'Life Safety, Smoke Control, Emergency Power',
        revision: 'Rev 2.1',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-05-1',
            itemNo: 1,
            section: 'Full Building Power Outage Simulation (Black-Building Test)',
            description: 'Open main incoming utility breaker; verify ATS signals generator start and transfers emergency bus',
            acceptanceCriteria: 'Emergency power online in <= 10 seconds per NFPA 110',
            responseType: 'both',
            unit: 'Seconds',
            minValue: 4,
            maxValue: 10,
            required: true,
          },
          {
            id: 'it-05-2',
            itemNo: 2,
            section: 'Smoke Control Zone Pressurization',
            description: 'Simulate fire alarm on Level 12; verify Staircase Pressurization Fan maintains positive pressure',
            acceptanceCriteria: 'Differential pressure between 50 Pa and 75 Pa with doors closed',
            responseType: 'both',
            unit: 'Pa',
            minValue: 50,
            maxValue: 75,
            required: true,
          },
          {
            id: 'it-05-3',
            itemNo: 3,
            section: 'Elevator Emergency Fireman Phase I & II Recall',
            description: 'Verify all passenger lifts recall to ground floor, doors open, and car enters fireman service',
            acceptanceCriteria: 'Recall executed per ASME A17.1 without trapping',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
    ];

    this.db.checklists = checklists;
  }

  private seedSampleOperationalData(admin: User, tech1: User, tech2: User, tech3: User) {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    // Seed 10 realistic assignments with various statuses
    // 1. Approved Pass (AHU-001, ATP-01)
    const cas1 = this.db.casActivities.find((c) => c.equipmentTag === 'AHU-001' && c.atpCode === 'ATP-01');
    const eq1 = this.db.equipment.find((e) => e.tag === 'AHU-001');

    if (cas1 && eq1) {
      const asg1: TaskAssignment = {
        id: 'asg-101',
        projectId: 'prj-01',
        projectName: 'Burj Al-Noor Commercial Tower & Central Plant',
        buildingId: eq1.buildingId,
        buildingName: 'Central Utility Plant (CUP)',
        discipline: eq1.discipline,
        system: eq1.system,
        equipmentId: eq1.id,
        equipmentTag: eq1.tag,
        equipmentName: eq1.name,
        casActivityId: cas1.id,
        atpCode: 'ATP-01',
        atpSubType: null,
        checklistId: 'chk-atp-01',
        checklistTitle: 'ATP-01 Installation Acceptance Verification Checklist',
        assignedToUserId: tech1.id,
        assignedToName: tech1.fullName,
        assignedByUserId: admin.id,
        scheduledDate: todayStr,
        scheduledTime: '08:30',
        durationMinutes: 120,
        priority: 'High',
        instructions: 'Carry out pre-installation alignment and verify spring isolator deflections against seismic specs.',
        status: 'Completed–Pass',
        active: false,
        createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
        updatedAt: new Date(Date.now() - 86400000).toISOString(),
      };
      this.db.assignments.push(asg1);
      cas1.status = 'Approved Pass';
      cas1.activeAssignmentId = asg1.id;
      eq1.status = 'Passed';

      const exec1: TestExecution = {
        id: 'exec-101',
        assignmentId: asg1.id,
        equipmentId: eq1.id,
        equipmentTag: eq1.tag,
        userId: tech1.id,
        userName: tech1.fullName,
        startedAt: new Date(Date.now() - 86400000 * 2 + 3600000).toISOString(),
        completedAt: new Date(Date.now() - 86400000 * 2 + 7200000).toISOString(),
        status: 'Approved',
        checklistResponses: [
          { itemId: 'it-01-1', result: 'Pass', remarks: 'Vibration isolators torqued to 85 Nm per drawing M-501' },
          { itemId: 'it-01-2', result: 'Pass', remarks: 'Duct flex connectors tested with smoke pencil, zero leakage' },
          { itemId: 'it-01-3', result: 'Pass', measuredValue: 0.12, remarks: 'Ground bonding resistance measured at 0.12 ohms' },
          { itemId: 'it-01-4', result: 'Pass', remarks: 'Stainless tag riveted on casing door' },
        ],
        measurementsSummary: 'Earth resistance: 0.12 Ω (Limit: <= 0.5 Ω). Deflection: 25mm.',
        generalRemarks: 'Unit physical installation complies with engineering submittal rev 3.',
        proposedResult: 'Pass',
        photos: [
          {
            id: 'ph-1',
            name: 'AHU-01_Mounting_Base.jpg',
            url: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80',
            type: 'image/jpeg',
            sizeBytes: 1024000,
            caption: 'Inertia base and seismic spring isolators inspected',
            uploadedAt: new Date().toISOString(),
          },
          {
            id: 'ph-2',
            name: 'AHU-01_Grounding_Bond.jpg',
            url: 'https://images.unsplash.com/photo-1581092335397-9583fe92d232?auto=format&fit=crop&w=600&q=80',
            type: 'image/jpeg',
            sizeBytes: 945000,
            caption: 'Ground braid bonding connection to main loop',
            uploadedAt: new Date().toISOString(),
          },
          {
            id: 'ph-3',
            name: 'AHU-01_Nameplate_Tagged.jpg',
            url: 'https://images.unsplash.com/photo-1581092580497-e0d23cbdf1dc?auto=format&fit=crop&w=600&q=80',
            type: 'image/jpeg',
            sizeBytes: 1120000,
            caption: 'Engraved tag verified against CAS register',
            uploadedAt: new Date().toISOString(),
          },
        ],
        documents: [],
        submittedAt: new Date(Date.now() - 86400000 * 2 + 7500000).toISOString(),
      };
      this.db.executions.push(exec1);

      const app1: AdminApproval = {
        id: 'app-101',
        executionId: exec1.id,
        assignmentId: asg1.id,
        equipmentId: eq1.id,
        adminUserId: admin.id,
        adminName: admin.fullName,
        decision: 'Approve–Pass',
        remarks: 'Excellent evidence submission. Installation acceptance endorsed.',
        approvedAt: new Date(Date.now() - 86400000).toISOString(),
      };
      this.db.approvals.push(app1);
    }

    // 2. Submitted for Review (AHU-001, ATP-03 Cx)
    const cas2 = this.db.casActivities.find((c) => c.equipmentTag === 'AHU-001' && c.atpCode === 'ATP-03' && c.atpSubType === 'Cx');
    if (cas2 && eq1) {
      const asg2: TaskAssignment = {
        id: 'asg-102',
        projectId: 'prj-01',
        projectName: 'Burj Al-Noor Commercial Tower & Central Plant',
        buildingId: eq1.buildingId,
        buildingName: 'Central Utility Plant (CUP)',
        discipline: eq1.discipline,
        system: eq1.system,
        equipmentId: eq1.id,
        equipmentTag: eq1.tag,
        equipmentName: eq1.name,
        casActivityId: cas2.id,
        atpCode: 'ATP-03',
        atpSubType: 'Cx',
        checklistId: 'chk-atp-03-cx',
        checklistTitle: 'ATP-03 Commissioning Functional Performance Test (Cx)',
        assignedToUserId: tech1.id,
        assignedToName: tech1.fullName,
        assignedByUserId: admin.id,
        scheduledDate: todayStr,
        scheduledTime: '10:00',
        durationMinutes: 180,
        priority: 'Critical',
        instructions: 'Test full load cooling coil temperature delta and record thermal images.',
        status: 'Submitted for Review',
        active: true,
        createdAt: new Date(Date.now() - 3600000 * 5).toISOString(),
        updatedAt: new Date(Date.now() - 3600000 * 1).toISOString(),
      };
      this.db.assignments.push(asg2);
      cas2.status = 'Submitted';
      cas2.activeAssignmentId = asg2.id;
      eq1.status = 'Testing';

      const exec2: TestExecution = {
        id: 'exec-102',
        assignmentId: asg2.id,
        equipmentId: eq1.id,
        equipmentTag: eq1.tag,
        userId: tech1.id,
        userName: tech1.fullName,
        startedAt: new Date(Date.now() - 3600000 * 4).toISOString(),
        completedAt: new Date(Date.now() - 3600000 * 1).toISOString(),
        status: 'Submitted',
        checklistResponses: [
          { itemId: 'it-03-cx-1', result: 'Pass', measuredValue: 28.5, remarks: 'Rated FLA: 32A. Measured: 28.5A steady' },
          { itemId: 'it-03-cx-2', result: 'Pass', measuredValue: 6.2, remarks: 'Inlet 6.1°C, Outlet 12.3°C, Delta = 6.2°C' },
          { itemId: 'it-03-cx-3', result: 'Pass', measuredValue: 1.8, remarks: 'Triaxial RMS 1.8 mm/s well below 2.8 threshold' },
          { itemId: 'it-03-cx-4', result: 'Pass', remarks: 'Modulation tested across 0, 25, 50, 75, 100%' },
        ],
        measurementsSummary: 'Current: 28.5A, Delta-T: 6.2°C, RMS Vibration: 1.8 mm/s',
        generalRemarks: 'Unit operated smoothly throughout the 4-hour performance run. Proposing Pass.',
        proposedResult: 'Pass',
        photos: [
          {
            id: 'ph-201',
            name: 'AHU-01_Current_Clamp.jpg',
            url: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80',
            type: 'image/jpeg',
            sizeBytes: 850000,
            caption: 'Fluke clamp meter showing 28.5A on Phase L1',
            uploadedAt: new Date().toISOString(),
          },
          {
            id: 'ph-202',
            name: 'AHU-01_Temperature_Probes.jpg',
            url: 'https://images.unsplash.com/photo-1581092335397-9583fe92d232?auto=format&fit=crop&w=600&q=80',
            type: 'image/jpeg',
            sizeBytes: 920000,
            caption: 'Chilled water supply and return well sensors test',
            uploadedAt: new Date().toISOString(),
          },
          {
            id: 'ph-203',
            name: 'AHU-01_Vibration_Probe.jpg',
            url: 'https://images.unsplash.com/photo-1581092580497-e0d23cbdf1dc?auto=format&fit=crop&w=600&q=80',
            type: 'image/jpeg',
            sizeBytes: 1040000,
            caption: 'Accelerometer attached to fan drive end bearing housing',
            uploadedAt: new Date().toISOString(),
          },
        ],
        documents: [],
        submittedAt: new Date(Date.now() - 3600000 * 1).toISOString(),
      };
      this.db.executions.push(exec2);
    }

    // 3. In Progress assignment (MDB-001, ATP-02 Pre-Cx)
    const eqElec = this.db.equipment.find((e) => e.tag === 'MDB-001');
    const casElec = this.db.casActivities.find((c) => c.equipmentTag === 'MDB-001' && c.atpCode === 'ATP-02');
    if (eqElec && casElec) {
      const asg3: TaskAssignment = {
        id: 'asg-103',
        projectId: 'prj-01',
        projectName: 'Burj Al-Noor Commercial Tower & Central Plant',
        buildingId: eqElec.buildingId,
        buildingName: 'Central Utility Plant (CUP)',
        discipline: eqElec.discipline,
        system: eqElec.system,
        equipmentId: eqElec.id,
        equipmentTag: eqElec.tag,
        equipmentName: eqElec.name,
        casActivityId: casElec.id,
        atpCode: 'ATP-02',
        atpSubType: null,
        checklistId: 'chk-atp-02',
        checklistTitle: 'ATP-02 Pre-Commissioning Static Checks & Energization',
        assignedToUserId: tech2.id,
        assignedToName: tech2.fullName,
        assignedByUserId: admin.id,
        scheduledDate: todayStr,
        scheduledTime: '13:00',
        durationMinutes: 120,
        priority: 'Critical',
        instructions: 'Ensure 1000V megger insulation test on all main incoming ACB busbars before racking in.',
        status: 'In Progress',
        active: true,
        createdAt: new Date(Date.now() - 3600000 * 3).toISOString(),
        updatedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
      };
      this.db.assignments.push(asg3);
      casElec.status = 'In Progress';
      casElec.activeAssignmentId = asg3.id;
      eqElec.status = 'Testing';
    }

    // 4. Assigned task for ICT (MFACP-001, ATP-04 Interface)
    const eqIct = this.db.equipment.find((e) => e.tag === 'MFACP-001');
    const casIct = this.db.casActivities.find((c) => c.equipmentTag === 'MFACP-001' && c.atpCode === 'ATP-04');
    if (eqIct && casIct) {
      const asg4: TaskAssignment = {
        id: 'asg-104',
        projectId: 'prj-01',
        projectName: 'Burj Al-Noor Commercial Tower & Central Plant',
        buildingId: eqIct.buildingId,
        buildingName: 'Tower Core (Fl 01-45)',
        discipline: eqIct.discipline,
        system: eqIct.system,
        equipmentId: eqIct.id,
        equipmentTag: eqIct.tag,
        equipmentName: eqIct.name,
        casActivityId: casIct.id,
        atpCode: 'ATP-04',
        atpSubType: null,
        checklistId: 'chk-atp-04',
        checklistTitle: 'ATP-04 Sub-System Interface Verification',
        assignedToUserId: tech3.id,
        assignedToName: tech3.fullName,
        assignedByUserId: admin.id,
        scheduledDate: todayStr,
        scheduledTime: '15:30',
        durationMinutes: 90,
        priority: 'High',
        instructions: 'Coordinate with HVAC team to verify AHU shutdown signal on simulated smoke alarm.',
        status: 'Assigned',
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.db.assignments.push(asg4);
      casIct.status = 'Assigned';
      casIct.activeAssignmentId = asg4.id;
    }

    // 5. Seed an Approved Fail with Retest Required (FCU-001, ATP-03 Cx)
    const eqFail = this.db.equipment.find((e) => e.tag === 'FCU-001');
    const casFail = this.db.casActivities.find((c) => c.equipmentTag === 'FCU-001' && c.atpCode === 'ATP-03' && c.atpSubType === 'Cx');
    if (eqFail && casFail) {
      const asgFail: TaskAssignment = {
        id: 'asg-105',
        projectId: 'prj-01',
        projectName: 'Burj Al-Noor Commercial Tower & Central Plant',
        buildingId: eqFail.buildingId,
        buildingName: 'Tower Core (Fl 01-45)',
        discipline: eqFail.discipline,
        system: eqFail.system,
        equipmentId: eqFail.id,
        equipmentTag: eqFail.tag,
        equipmentName: eqFail.name,
        casActivityId: casFail.id,
        atpCode: 'ATP-03',
        atpSubType: 'Cx',
        checklistId: 'chk-atp-03-cx',
        checklistTitle: 'ATP-03 Commissioning Functional Performance Test (Cx)',
        assignedToUserId: tech1.id,
        assignedToName: tech1.fullName,
        assignedByUserId: admin.id,
        scheduledDate: '2026-09-18',
        scheduledTime: '11:00',
        durationMinutes: 60,
        priority: 'Medium',
        instructions: 'Verify temperature pull-down and modulating valve response.',
        status: 'Retest Required',
        active: false,
        createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
        updatedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      };
      this.db.assignments.push(asgFail);
      casFail.status = 'Approved Fail';
      eqFail.status = 'Failed';

      const appFail: AdminApproval = {
        id: 'app-105',
        executionId: 'exec-105-mock',
        assignmentId: asgFail.id,
        equipmentId: eqFail.id,
        adminUserId: admin.id,
        adminName: admin.fullName,
        decision: 'Approve–Fail',
        remarks: 'Cooling coil delta-T only 2.1°C due to stuck Belimo 2-way valve actuator.',
        failureReason: 'Actuator 24VAC control signal disconnected at terminal block; valve stuck at 15% open.',
        correctiveAction: 'Contractor to replace actuator harness, re-seat valve stem, and schedule retest.',
        approvedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      };
      this.db.approvals.push(appFail);
    }

    // Seed Initial Notifications
    this.db.notifications.push(
      {
        id: 'nt-01',
        userId: admin.id,
        title: 'Test Submitted for Review',
        message: 'Rashid Al-Mansoor submitted ATP-03 Cx results for AHU-001 with 3 site photos.',
        type: 'submission',
        link: '/review',
        read: false,
        createdAt: new Date(Date.now() - 3600000).toISOString(),
      },
      {
        id: 'nt-02',
        userId: tech3.id,
        title: 'New Task Assignment: MFACP-001',
        message: 'Amersohail assigned you ATP-04 Interface test for MFACP-001.',
        type: 'assignment',
        link: '/tasks',
        read: false,
        createdAt: new Date().toISOString(),
      }
    );

    // Seed Audit Log
    this.db.auditLog.push(
      {
        id: 'aud-01',
        userId: admin.id,
        username: admin.username,
        role: admin.role,
        action: 'PROJECT_SEEDED',
        entityType: 'Project',
        entityId: 'prj-01',
        details: 'Initialized Burj Al-Noor Commercial Tower with 844 equipment units and ~4,200 CAS planned activities.',
        timestamp: new Date(Date.now() - 86400000 * 5).toISOString(),
      },
      {
        id: 'aud-02',
        userId: admin.id,
        username: admin.username,
        role: admin.role,
        action: 'APPROVAL_DECIDED',
        entityType: 'AdminApproval',
        entityId: 'app-101',
        details: 'Approved Pass for AHU-001 ATP-01 Installation Acceptance Test.',
        timestamp: new Date(Date.now() - 86400000).toISOString(),
      }
    );
  }

  // ==========================================
  // Session & Authentication
  // ==========================================
  public createSession(userId: string): string {
    const token = Math.random().toString(36).substring(2) + Date.now().toString(36) + Math.random().toString(36).substring(2);
    if (!this.db.activeSessions) this.db.activeSessions = {};
    this.db.activeSessions[token] = { userId, createdAt: Date.now() };
    this.activeSessions.set(token, { userId, createdAt: Date.now() });
    this.persist();
    return token;
  }

  public getUserByToken(token: string): User | null {
    let session = this.activeSessions.get(token);
    if (!session && this.db.activeSessions && this.db.activeSessions[token]) {
      session = this.db.activeSessions[token];
      this.activeSessions.set(token, session);
    }
    if (!session) return null;
    const user = this.db.users.find((u) => u.id === session!.userId);
    if (!user || !user.active) return null;
    return user;
  }

  public destroySession(token: string) {
    this.activeSessions.delete(token);
    if (this.db.activeSessions && this.db.activeSessions[token]) {
      delete this.db.activeSessions[token];
      this.persist();
    }
  }

  public getUserByEmailOrUsername(identifier: string): { user: User; passwordHash: string } | null {
    const clean = identifier.trim().toLowerCase();
    const user = this.db.users.find((u) => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean);
    if (!user) return null;
    const passwordHash = this.db.userCredentials[user.id];
    return { user, passwordHash };
  }

  public registerAdminIfEmpty(user: Omit<User, 'id' | 'createdAt'>, rawPassword: string): User {
    const now = new Date().toISOString();
    const newUser: User = {
      ...user,
      id: `usr-${Date.now()}`,
      role: 'admin',
      active: true,
      createdAt: now,
    };
    this.db.users.push(newUser);
    this.db.userCredentials[newUser.id] = hashPassword(rawPassword);
    this.persist();
    return newUser;
  }

  // ==========================================
  // Team Management (Admin Only)
  // ==========================================
  public createTeamMember(
    adminUser: User,
    data: {
      fullName: string;
      username: string;
      email: string;
      password: string;
      discipline: DisciplineType | 'All';
      phone?: string;
      role?: UserRole;
      projectIds?: string[];
      primaryProjectId?: string;
    }
  ): User {
    // Check duplicate email or username
    const exists = this.db.users.some(
      (u) => u.email.toLowerCase() === data.email.toLowerCase() || u.username.toLowerCase() === data.username.toLowerCase()
    );
    if (exists) {
      throw new Error('A user with this username or email already exists.');
    }

    const assignedProjects = data.projectIds && data.projectIds.length > 0
      ? data.projectIds
      : data.primaryProjectId
      ? [data.primaryProjectId]
      : ['prj-01'];

    const now = new Date().toISOString();
    const newUser: User = {
      id: `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fullName: data.fullName,
      username: data.username.toLowerCase().trim(),
      email: data.email.toLowerCase().trim(),
      role: data.role || 'team_member',
      discipline: data.discipline,
      phone: data.phone,
      active: true,
      projectIds: assignedProjects,
      primaryProjectId: data.primaryProjectId || assignedProjects[0],
      createdAt: now,
    };

    this.db.users.push(newUser);
    this.db.userCredentials[newUser.id] = hashPassword(data.password);

    this.logAudit(adminUser, 'CREATE_USER', 'User', newUser.id, `Created team member @${newUser.username} (${newUser.fullName})`);
    this.persist();
    return newUser;
  }

  public updateUserStatus(adminUser: User, userId: string, active: boolean): User {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');
    user.active = active;
    this.logAudit(adminUser, 'UPDATE_USER_STATUS', 'User', user.id, `Set status to ${active ? 'Active' : 'Inactive'}`);
    this.persist();
    return user;
  }

  public updateTeamMember(
    adminUser: User,
    userId: string,
    data: {
      username?: string;
      fullName?: string;
      email?: string;
      phone?: string;
      discipline?: DisciplineType | 'All';
      role?: UserRole;
      projectIds?: string[];
      primaryProjectId?: string;
    }
  ): User {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');

    if (data.username && data.username.toLowerCase().trim() !== user.username.toLowerCase()) {
      const newUsername = data.username.toLowerCase().trim();
      const duplicate = this.db.users.some((u) => u.id !== userId && u.username.toLowerCase() === newUsername);
      if (duplicate) throw new Error(`Username @${newUsername} is already taken.`);
      user.username = newUsername;
    }

    if (data.email && data.email.toLowerCase().trim() !== user.email.toLowerCase()) {
      const newEmail = data.email.toLowerCase().trim();
      const duplicate = this.db.users.some((u) => u.id !== userId && u.email.toLowerCase() === newEmail);
      if (duplicate) throw new Error(`Email ${newEmail} is already registered.`);
      user.email = newEmail;
    }

    if (data.fullName !== undefined) {
      user.fullName = data.fullName.trim();
      this.db.assignments.filter((a) => a.assignedToUserId === userId).forEach((a) => {
        a.assignedToName = user.fullName;
      });
    }

    if (data.phone !== undefined) user.phone = data.phone.trim();
    if (data.discipline !== undefined) user.discipline = data.discipline;
    if (data.role !== undefined) user.role = data.role;
    if (data.projectIds !== undefined) user.projectIds = data.projectIds;
    if (data.primaryProjectId !== undefined) user.primaryProjectId = data.primaryProjectId;

    this.logAudit(adminUser, 'UPDATE_USER', 'User', user.id, `Updated team member profile @${user.username} (${user.fullName})`);
    this.persist();
    return user;
  }

  public deleteTeamMember(adminUser: User, userId: string): boolean {
    if (userId === adminUser.id) {
      throw new Error('Cannot delete your own logged-in administrator account.');
    }
    const index = this.db.users.findIndex((u) => u.id === userId);
    if (index === -1) throw new Error('User not found');
    const user = this.db.users[index];

    this.db.users.splice(index, 1);
    delete this.db.userCredentials[userId];

    for (const [token, sess] of this.activeSessions.entries()) {
      if (sess.userId === userId) {
        this.activeSessions.delete(token);
      }
    }

    this.logAudit(adminUser, 'DELETE_USER', 'User', userId, `Removed team member @${user.username} (${user.fullName})`);
    this.persist();
    return true;
  }

  public resetUserPassword(adminUser: User, userId: string, newPassword: string): boolean {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');
    this.db.userCredentials[user.id] = hashPassword(newPassword);
    this.logAudit(adminUser, 'RESET_PASSWORD', 'User', user.id, `Reset password for @${user.username}`);
    this.persist();
    return true;
  }

  public getUsers(projectId?: string): User[] {
    if (!projectId || projectId === 'All') {
      return this.db.users;
    }
    return this.db.users.filter((u) => {
      if (u.role === 'admin') return true;
      if (u.primaryProjectId === projectId) return true;
      if (u.projectIds && u.projectIds.includes(projectId)) return true;
      return false;
    });
  }

  // ==========================================
  // Metrics & Dashboard
  // ==========================================
  public getDashboardMetrics(projectId?: string): DashboardMetrics {
    const totalProjects = this.db.projects.filter((p) => !p.archived).length;
    let casList = this.db.casActivities;
    let asgList = this.db.assignments;

    if (projectId) {
      casList = casList.filter((c) => c.projectId === projectId);
      asgList = asgList.filter((a) => a.projectId === projectId);
    }

    const totalPlannedActivities = casList.length;

    const assigned = asgList.filter((a) => a.active && a.status === 'Assigned').length;
    const inProgress = asgList.filter((a) => a.active && a.status === 'In Progress').length;
    const submitted = asgList.filter((a) => a.active && a.status === 'Submitted for Review').length;

    // Only approved results move official approved figures!
    const approvedPass = casList.filter((c) => c.status === 'Approved Pass').length;
    const approvedFail = casList.filter((c) => c.status === 'Approved Fail').length;

    const pending = totalPlannedActivities - (approvedPass + approvedFail);
    const rescheduled = asgList.filter((a) => a.status === 'Rescheduled').length;
    const retestRequired = asgList.filter((a) => a.status === 'Retest Required').length;

    const todayStr = new Date().toISOString().split('T')[0];
    const todayTests = asgList.filter((a) => a.scheduledDate === todayStr).length;

    const overdue = asgList.filter(
      (a) => a.active && (a.status === 'Assigned' || a.status === 'In Progress') && a.scheduledDate < todayStr
    ).length;

    const criticalHigh = asgList.filter(
      (a) => a.active && (a.priority === 'Critical' || a.priority === 'High')
    ).length;

    const overallCompletionPercentage =
      totalPlannedActivities > 0 ? Math.round((approvedPass / totalPlannedActivities) * 1000) / 10 : 0;

    const disciplines: DisciplineType[] = ['Mechanical', 'Electrical', 'ICT'];
    const disciplineBreakdown = disciplines.map((disc) => {
      const activities = casList.filter((c) => c.discipline === disc);
      const total = activities.length;
      const pass = activities.filter((c) => c.status === 'Approved Pass').length;
      const fail = activities.filter((c) => c.status === 'Approved Fail').length;

      const asg = asgList.filter((a) => a.discipline === disc);
      const discAssigned = asg.filter((a) => a.active && a.status === 'Assigned').length;
      const discInProgress = asg.filter((a) => a.active && a.status === 'In Progress').length;
      const discSubmitted = asg.filter((a) => a.active && a.status === 'Submitted for Review').length;

      const pct = total > 0 ? Math.round((pass / total) * 1000) / 10 : 0;

      return {
        discipline: disc,
        totalActivities: total,
        assigned: discAssigned,
        inProgress: discInProgress,
        submitted: discSubmitted,
        approvedPass: pass,
        approvedFail: fail,
        completionPercentage: pct,
      };
    });

    return {
      totalProjects,
      totalPlannedActivities,
      totalAssigned: assigned,
      totalInProgress: inProgress,
      totalSubmittedForReview: submitted,
      totalApprovedPass: approvedPass,
      totalApprovedFail: approvedFail,
      totalPending: pending,
      totalRescheduled: rescheduled,
      totalRetestRequired: retestRequired,
      totalOverdue: overdue,
      totalCriticalHigh: criticalHigh,
      todayTests,
      overallCompletionPercentage,
      disciplineBreakdown,
    };
  }

  // ==========================================
  // Assignments (with Duplicate Prevention Partial Rule)
  // ==========================================
  public checkDuplicateActiveAssignment(
    projectId: string,
    equipmentId: string,
    atpCode: ATPCode,
    atpSubType: ATPSubType,
    casActivityId: string
  ): TaskAssignment | null {
    // Unique partial index on (project, equipment, atp, atp_subtype, cas_activity) for active assignments to stop duplicates
    const existing = this.db.assignments.find(
      (a) =>
        a.active &&
        a.projectId === projectId &&
        a.equipmentId === equipmentId &&
        a.atpCode === atpCode &&
        a.atpSubType === atpSubType &&
        a.casActivityId === casActivityId &&
        a.status !== 'Completed–Pass' &&
        a.status !== 'Cancelled'
    );
    return existing || null;
  }

  public createAssignment(
    user: User,
    rawPayload: Omit<TaskAssignment, 'id' | 'createdAt' | 'updatedAt' | 'active'> & {
      customChecklist?: {
        title: string;
        discipline: DisciplineType;
        atpCode: ATPCode;
        atpSubType?: ATPSubType;
        equipmentTypeName?: string;
        items: Array<{
          itemNumber: string;
          section: string;
          description: string;
          acceptanceCriteria: string;
          responseType: 'PassFail' | 'Measurement' | 'Both';
          unit?: string;
          minValue?: number;
          maxValue?: number;
          mandatory: boolean;
        }>;
      };
    }
  ): TaskAssignment {
    const { customChecklist, ...data } = rawPayload;

    // If a custom checklist was written by the admin, create it first
    if (customChecklist && customChecklist.title && customChecklist.items?.length > 0) {
      const createdChk = this.createChecklist(user, {
        title: customChecklist.title.trim(),
        code: `CHK-CUST-${Date.now().toString().slice(-4)}`,
        discipline: customChecklist.discipline || data.discipline || 'Mechanical',
        atpCode: customChecklist.atpCode || data.atpCode,
        atpSubType: customChecklist.atpSubType || data.atpSubType,
        equipmentTypeName: customChecklist.equipmentTypeName || 'MEP Equipment',
        revision: 'Rev 1.0 (Custom)',
        archived: false,
        items: customChecklist.items.map((it, idx) => ({
          id: `item-${Date.now()}-${idx + 1}`,
          itemNumber: it.itemNumber || `${idx + 1}.0`,
          section: it.section || 'Field Verification',
          description: it.description,
          acceptanceCriteria: it.acceptanceCriteria,
          responseType: it.responseType || 'PassFail',
          unit: it.unit,
          minValue: it.minValue,
          maxValue: it.maxValue,
          mandatory: it.mandatory !== false,
        })),
      });
      data.checklistId = createdChk.id;
      data.checklistTitle = createdChk.title;
    }

    // Enrich missing fields from database records
    const eq = this.db.equipment.find((e) => e.id === data.equipmentId);
    const assignedUser = this.db.users.find((u) => u.id === data.assignedToUserId);
    const prj = this.db.projects.find((p) => p.id === data.projectId) || this.db.projects[0];
    const bld = this.db.buildings.find((b) => b.id === (data.buildingId || eq?.buildingId)) || this.db.buildings[0];
    let chk = this.db.checklists.find((c) => c.id === data.checklistId);

    let cas = data.casActivityId ? this.db.casActivities.find((c) => c.id === data.casActivityId) : undefined;
    if (!cas && eq) {
      cas = this.db.casActivities.find((c) => c.equipmentId === eq.id && c.atpCode === data.atpCode);
    }

    const equipmentTag = data.equipmentTag || eq?.tag || cas?.equipmentTag || 'EQ-UNIT';
    const equipmentName = data.equipmentName || eq?.name || cas?.equipmentName || 'MEP Equipment';
    const projectName = data.projectName || prj?.name || 'KAFD';
    const buildingName = data.buildingName || bld?.name || 'KAFD Building';
    const discipline = data.discipline || eq?.discipline || 'Mechanical';
    const system = data.system || eq?.system || 'General System';
    const assignedToName = data.assignedToName || assignedUser?.fullName || 'Assigned Technician';
    const checklistTitle = data.checklistTitle || chk?.title || `${data.atpCode} Commissioning Checklist`;
    const taskTitle = (data as any).taskTitle || `${equipmentTag} - ${data.atpCode} Commissioning Verification`;
    const instructions = data.instructions?.trim()
      ? data.instructions.trim()
      : `Perform ${data.atpCode} field verification and testing for ${equipmentTag} (${equipmentName}) as per commissioning method statements. Verify all checklist inspection points, record measured operational data, and upload clear site test photos.`;
    const casActivityId = data.casActivityId || cas?.id || `cas-${Date.now()}`;

    // 1. Check duplicate active assignment
    const duplicate = this.checkDuplicateActiveAssignment(
      data.projectId || prj?.id || 'prj-01',
      data.equipmentId,
      data.atpCode,
      data.atpSubType,
      casActivityId
    );

    if (duplicate) {
      throw new Error(
        `Active assignment already exists for ${equipmentTag} (${data.atpCode}${
          data.atpSubType ? ' - ' + data.atpSubType : ''
        }) assigned to ${duplicate.assignedToName} (Status: ${duplicate.status}). Duplicate active assignments are blocked.`
      );
    }

    const now = new Date().toISOString();

    // Check if admin provided a custom written checklist to attach
    if ((data as any).customChecklist && (data as any).customChecklist.title) {
      const cData = (data as any).customChecklist;
      const customChk: Checklist = {
        id: `chk-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        code: `CHK-${data.atpCode}-${cData.discipline || discipline}-${Date.now().toString().slice(-4)}`,
        title: cData.title.trim(),
        discipline: cData.discipline || discipline,
        equipmentTypeName: cData.equipmentTypeName || equipmentName,
        atpCode: data.atpCode,
        atpSubType: data.atpSubType || undefined,
        revision: 'Rev 1.0 (Custom Protocol)',
        archived: false,
        items: (cData.items || []).map((it: any, idx: number) => ({
          id: it.id || `item-c-${Date.now()}-${idx + 1}`,
          order: idx + 1,
          description: it.description,
          acceptanceCriteria: it.acceptanceCriteria,
          responseType: it.responseType || 'boolean',
          unit: it.unit,
          minValue: it.minValue,
          maxValue: it.maxValue,
          mandatory: it.mandatory !== false,
        })),
        createdAt: now,
        createdByUserId: user.id,
        createdByName: user.fullName,
      };
      this.db.checklists.push(customChk);
      chk = customChk;
      this.logAudit(user, 'CREATE_CHECKLIST', 'Checklist', customChk.id, `Created custom checklist "${customChk.title}" attached to task`);
      realtimeHub.broadcast('checklist:created', { checklist: customChk });
    } else if (!chk && data.checklistId) {
      chk = this.db.checklists.find((c) => c.id === data.checklistId);
    }

    if (!chk) {
      chk = this.db.checklists.find((c) => c.atpCode === data.atpCode && c.discipline === discipline) ||
            this.db.checklists.find((c) => c.atpCode === data.atpCode) ||
            this.db.checklists[0];
    }

    const resolvedChecklistTitle = chk?.title || data.checklistTitle || `${data.atpCode} Commissioning Checklist`;
    const resolvedChecklistId = chk?.id || data.checklistId || '';

    const newAssignment: TaskAssignment = {
      ...data,
      id: `asg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      projectId: data.projectId || prj?.id || 'prj-01',
      projectName,
      buildingId: data.buildingId || bld?.id || 'bld-01',
      buildingName,
      discipline,
      system,
      equipmentId: data.equipmentId,
      equipmentTag,
      equipmentName,
      location: data.location || eq?.location || '',
      casActivityId,
      atpCode: data.atpCode,
      atpSubType: data.atpSubType || null,
      checklistId: resolvedChecklistId,
      checklistTitle: resolvedChecklistTitle,
      assignedToUserId: data.assignedToUserId,
      assignedToName,
      assignedByUserId: user.id,
      scheduledDate: data.scheduledDate,
      scheduledTime: data.scheduledTime,
      durationMinutes: Number(data.durationMinutes) || 120,
      priority: data.priority || 'Medium',
      instructions,
      taskTitle,
      status: 'Assigned',
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    this.db.assignments.push(newAssignment);

    // Update CAS Activity status
    if (cas) {
      cas.status = 'Assigned';
      cas.activeAssignmentId = newAssignment.id;
    }

    // Update Equipment status
    if (eq && eq.status === 'Planned') {
      eq.status = 'Testing';
    }

    // Notify assigned team member with full, explicit instructions
    const notification: NotificationItem = {
      id: `nt-${Date.now()}`,
      userId: data.assignedToUserId,
      title: `New Task Assigned: ${equipmentTag} (${data.atpCode})`,
      message: `${user.fullName} assigned you "${taskTitle}". Scheduled for ${data.scheduledDate} at ${data.scheduledTime}. Priority: ${data.priority}.`,
      type: 'assignment',
      link: '/tasks',
      read: false,
      createdAt: now,
    };
    this.db.notifications.unshift(notification);

    this.logAudit(
      user,
      'CREATE_ASSIGNMENT',
      'TaskAssignment',
      newAssignment.id,
      `Assigned ${equipmentTag} (${data.atpCode}) to ${assignedToName} with priority ${data.priority}`
    );

    this.persist();

    // Broadcast real-time event
    realtimeHub.broadcast('assignment:created', { assignment: newAssignment, notification });

    return newAssignment;
  }

  public updateAssignment(adminUser: User, assignmentId: string, updates: Partial<TaskAssignment>): TaskAssignment {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    const prevUserId = asg.assignedToUserId;
    const now = new Date().toISOString();

    if (updates.assignedToUserId && updates.assignedToUserId !== prevUserId) {
      const newTech = this.db.users.find((u) => u.id === updates.assignedToUserId);
      if (newTech) {
        asg.assignedToUserId = newTech.id;
        asg.assignedToName = newTech.fullName;

        // Notify new technician
        this.db.notifications.unshift({
          id: `nt-${Date.now()}-new`,
          userId: newTech.id,
          title: `Task Reassigned: ${asg.equipmentTag} (${asg.atpCode})`,
          message: `${adminUser.fullName} reassigned task "${asg.equipmentTag} (${asg.atpCode})" to you. Scheduled for ${updates.scheduledDate || asg.scheduledDate}.`,
          type: 'assignment',
          link: '/tasks',
          read: false,
          createdAt: now,
        });

        // Notify previous technician
        this.db.notifications.unshift({
          id: `nt-${Date.now()}-prev`,
          userId: prevUserId,
          title: `Task Reassigned: ${asg.equipmentTag} (${asg.atpCode})`,
          message: `Task ${asg.equipmentTag} (${asg.atpCode}) was reassigned to ${newTech.fullName} by ${adminUser.fullName}.`,
          type: 'assignment',
          link: '/tasks',
          read: false,
          createdAt: now,
        });
      }
    }

    if (updates.checklistId && updates.checklistId !== asg.checklistId) {
      const chk = this.db.checklists.find((c) => c.id === updates.checklistId);
      if (chk) {
        asg.checklistId = chk.id;
        asg.checklistTitle = chk.title;
      }
    }

    if (updates.scheduledDate) asg.scheduledDate = updates.scheduledDate;
    if (updates.scheduledTime) asg.scheduledTime = updates.scheduledTime;
    if (updates.durationMinutes) asg.durationMinutes = Number(updates.durationMinutes);
    if (updates.priority) asg.priority = updates.priority;
    if (updates.instructions !== undefined) asg.instructions = updates.instructions;
    if (updates.location !== undefined) asg.location = updates.location;
    if (updates.status) asg.status = updates.status;
    if (updates.taskTitle) asg.taskTitle = updates.taskTitle;

    asg.updatedAt = now;

    this.logAudit(
      adminUser,
      'UPDATE_ASSIGNMENT',
      'TaskAssignment',
      asg.id,
      `Updated assignment ${asg.equipmentTag} (${asg.atpCode}). Assigned to: ${asg.assignedToName}`
    );

    this.persist();

    realtimeHub.broadcast('assignment:updated', { assignment: asg });
    return asg;
  }

  public deleteAssignment(adminUser: User, assignmentId: string): { success: boolean; message: string } {
    const idx = this.db.assignments.findIndex((a) => a.id === assignmentId);
    if (idx === -1) throw new Error('Assignment not found');
    const asg = this.db.assignments[idx];

    // Reset CAS activity status back to Planned
    if (asg.casActivityId) {
      const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
      if (cas) {
        cas.status = 'Planned';
        cas.activeAssignmentId = undefined;
        realtimeHub.broadcast('cas:updated', { cas });
      }
    }

    // Recompute equipment status back to Planned if no remaining passed or active testing assignments
    const eq = this.db.equipment.find((e) => e.id === asg.equipmentId);
    if (eq) {
      const otherAsgs = this.db.assignments.filter(
        (a) => a.id !== asg.id && a.equipmentId === asg.equipmentId && a.active && a.status !== 'Cancelled'
      );
      const hasFailed = otherAsgs.some((a) => a.status === 'Failed' || a.status === 'Returned for Correction');
      const hasTesting = otherAsgs.some(
        (a) =>
          a.status === 'In Progress' ||
          a.status === 'Assigned' ||
          a.status === 'Accepted' ||
          a.status === 'Submitted for Review'
      );
      const hasPass = otherAsgs.length > 0 && otherAsgs.some((a) => a.status === 'Completed–Pass');

      if (hasFailed) {
        eq.status = 'Failed';
      } else if (hasTesting) {
        eq.status = 'Testing';
      } else if (hasPass) {
        eq.status = 'Passed';
      } else {
        eq.status = 'Planned';
      }
      realtimeHub.broadcast('equipment:updated', { equipment: eq });
    }

    // Remove any test executions & approvals for this assignment
    this.db.executions = this.db.executions.filter((e) => e.assignmentId !== asg.id);
    this.db.approvals = this.db.approvals.filter((ap) => ap.assignmentId !== asg.id);

    // Remove assignment from database
    this.db.assignments.splice(idx, 1);

    // Notify technician of task removal
    const notification: NotificationItem = {
      id: `nt-${Date.now()}`,
      userId: asg.assignedToUserId,
      title: `Task Removed: ${asg.equipmentTag} (${asg.atpCode})`,
      message: `Assignment for ${asg.equipmentTag} (${asg.atpCode}) has been removed/cancelled by ${adminUser.fullName}.`,
      type: 'assignment',
      link: '/tasks',
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.db.notifications.unshift(notification);

    this.logAudit(
      adminUser,
      'DELETE_ASSIGNMENT',
      'TaskAssignment',
      asg.id,
      `Removed assigned task ${asg.equipmentTag} (${asg.atpCode}) previously assigned to ${asg.assignedToName}`
    );

    this.persist();

    // Broadcast real-time event
    realtimeHub.broadcast('assignment:deleted', { assignmentId: asg.id, assignedToUserId: asg.assignedToUserId });

    return { success: true, message: `Task for ${asg.equipmentTag} (${asg.atpCode}) has been successfully removed.` };
  }

  public reassignAssignment(adminUser: User, assignmentId: string, newUserId: string, remarks?: string): TaskAssignment {
    return this.updateAssignment(adminUser, assignmentId, {
      assignedToUserId: newUserId,
      instructions: remarks ? undefined : undefined,
    });
  }

  // ==========================================
  // Team Member Execution Flow
  // ==========================================
  public acceptAssignment(user: User, assignmentId: string): TaskAssignment {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized to modify this assignment');
    }

    asg.status = 'Accepted';
    asg.updatedAt = new Date().toISOString();

    // Notify Admin
    this.notifyAdmin(
      'Task Accepted',
      `${user.fullName} accepted task ${asg.equipmentTag} (${asg.atpCode}).`,
      'assignment'
    );

    this.logAudit(user, 'ACCEPT_ASSIGNMENT', 'TaskAssignment', asg.id, `Accepted task ${asg.equipmentTag}`);
    this.persist();

    realtimeHub.broadcast('assignment:updated', { assignment: asg });
    return asg;
  }

  public startTestExecution(user: User, assignmentId: string): { assignment: TaskAssignment; execution: TestExecution } {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized to start this test');
    }

    const now = new Date().toISOString();
    asg.status = 'In Progress';
    asg.updatedAt = now;

    // Update CAS Activity status
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    if (cas) {
      cas.status = 'In Progress';
    }

    // Find or create draft execution
    let exec = this.db.executions.find((e) => e.assignmentId === assignmentId);
    if (!exec) {
      exec = {
        id: `exec-${Date.now()}`,
        assignmentId: asg.id,
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        userId: user.id,
        userName: user.fullName,
        startedAt: now,
        status: 'Draft',
        checklistResponses: [],
        generalRemarks: '',
        proposedResult: 'Pass',
        photos: [],
        documents: [],
      };
      this.db.executions.push(exec);
    }

    this.logAudit(user, 'START_TEST', 'TestExecution', exec.id, `Started testing ${asg.equipmentTag} (${asg.atpCode})`);
    this.persist();

    realtimeHub.broadcast('execution:started', { assignment: asg, execution: exec });
    return { assignment: asg, execution: exec };
  }

  public submitTestExecution(
    user: User,
    assignmentId: string,
    data: {
      checklistResponses: any[];
      measurementsSummary?: string;
      generalRemarks: string;
      proposedResult: 'Pass' | 'Fail' | 'Reschedule';
      photos: any[];
      documents: any[];
    }
  ): { assignment: TaskAssignment; execution: TestExecution } {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized');
    }

    // STRICT VALIDATION: Minimum 3 live site photos required by MEP commissioning spec!
    if (!data.photos || data.photos.length < 3) {
      throw new Error('Minimum of 3 site photos are required for submission as official commissioning evidence.');
    }

    const now = new Date().toISOString();

    let exec = this.db.executions.find((e) => e.assignmentId === assignmentId);
    if (!exec) {
      exec = {
        id: `exec-${Date.now()}`,
        assignmentId: asg.id,
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        userId: user.id,
        userName: user.fullName,
        startedAt: now,
        status: 'Submitted',
        checklistResponses: data.checklistResponses,
        measurementsSummary: data.measurementsSummary,
        generalRemarks: data.generalRemarks,
        proposedResult: data.proposedResult,
        photos: data.photos,
        documents: data.documents,
        submittedAt: now,
      };
      this.db.executions.push(exec);
    } else {
      exec.checklistResponses = data.checklistResponses;
      exec.measurementsSummary = data.measurementsSummary;
      exec.generalRemarks = data.generalRemarks;
      exec.proposedResult = data.proposedResult;
      exec.photos = data.photos;
      exec.documents = data.documents;
      exec.completedAt = now;
      exec.submittedAt = now;
      exec.status = 'Submitted';
    }

    // Set assignment status to "Submitted for Review"
    asg.status = 'Submitted for Review';
    asg.updatedAt = now;

    // Update CAS Activity status
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    if (cas) {
      cas.status = 'Submitted';
    }

    // Notify Administrator immediately
    this.notifyAdmin(
      'New Test Submitted for Review',
      `${user.fullName} submitted test evidence for ${asg.equipmentTag} (${asg.atpCode}) with ${data.photos.length} photos. Proposed Result: ${data.proposedResult}.`,
      'submission',
      asg.id
    );

    this.logAudit(
      user,
      'SUBMIT_TEST',
      'TestExecution',
      exec.id,
      `Submitted ${asg.equipmentTag} (${asg.atpCode}) with ${data.photos.length} photos. Proposed: ${data.proposedResult}`
    );

    this.persist();

    realtimeHub.broadcast('execution:submitted', { assignment: asg, execution: exec });
    return { assignment: asg, execution: exec };
  }

  // ==========================================
  // Admin Approval Decisions (4 Choices)
  // 1. Approve–Pass
  // 2. Approve–Fail (with failure description, corrective action, optional retest)
  // 3. Reschedule
  // 4. Return for Correction
  // ==========================================
  public decideApproval(
    adminUser: User,
    data: {
      assignmentId: string;
      decision: 'Approve–Pass' | 'Approve–Fail' | 'Reschedule' | 'Return for Correction';
      remarks: string;
      failureReason?: string;
      correctiveAction?: string;
      createRetest?: boolean;
      newScheduledDate?: string;
      newScheduledTime?: string;
    }
  ): { approval: AdminApproval; assignment: TaskAssignment; retestAssignment?: TaskAssignment } {
    if (adminUser.role !== 'admin') {
      throw new Error('Only the Administrator can make approval decisions.');
    }

    const asg = this.db.assignments.find((a) => a.id === data.assignmentId);
    if (!asg) throw new Error('Assignment not found');

    const exec = this.db.executions.find((e) => e.assignmentId === data.assignmentId);
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    const eq = this.db.equipment.find((e) => e.id === asg.equipmentId);

    const now = new Date().toISOString();
    let retestAssignment: TaskAssignment | undefined;

    const approval: AdminApproval = {
      id: `app-${Date.now()}`,
      executionId: exec?.id || 'n/a',
      assignmentId: asg.id,
      equipmentId: asg.equipmentId,
      adminUserId: adminUser.id,
      adminName: adminUser.fullName,
      decision: data.decision,
      remarks: data.remarks,
      failureReason: data.failureReason,
      correctiveAction: data.correctiveAction,
      newScheduledDate: data.newScheduledDate,
      approvedAt: now,
    };

    if (data.decision === 'Approve–Pass') {
      asg.status = 'Completed–Pass';
      asg.active = false;
      asg.updatedAt = now;

      if (cas) {
        cas.status = 'Approved Pass';
        cas.activeAssignmentId = undefined;
      }
      if (eq) {
        eq.status = 'Passed';
      }
      if (exec) {
        exec.status = 'Approved';
      }

      // Notify team member
      this.notifyUser(
        asg.assignedToUserId,
        'Test Approved: Pass',
        `Your test for ${asg.equipmentTag} (${asg.atpCode}) has been Approved as PASS by ${adminUser.fullName}.`,
        'approval'
      );
    } else if (data.decision === 'Approve–Fail') {
      asg.status = 'Failed';
      asg.active = false;
      asg.updatedAt = now;

      if (cas) {
        cas.status = 'Approved Fail';
        cas.activeAssignmentId = undefined;
      }
      if (eq) {
        eq.status = 'Failed';
      }
      if (exec) {
        exec.status = 'Rejected';
      }

      // If retest requested, create retest assignment
      if (data.createRetest && cas) {
        const retestDate = data.newScheduledDate || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];
        asg.status = 'Retest Required';

        retestAssignment = {
          id: `asg-retest-${Date.now()}`,
          projectId: asg.projectId,
          projectName: asg.projectName,
          buildingId: asg.buildingId,
          buildingName: asg.buildingName,
          discipline: asg.discipline,
          system: asg.system,
          equipmentId: asg.equipmentId,
          equipmentTag: asg.equipmentTag,
          equipmentName: asg.equipmentName,
          casActivityId: asg.casActivityId,
          atpCode: asg.atpCode,
          atpSubType: asg.atpSubType,
          checklistId: asg.checklistId,
          checklistTitle: asg.checklistTitle,
          assignedToUserId: asg.assignedToUserId,
          assignedToName: asg.assignedToName,
          assignedByUserId: adminUser.id,
          scheduledDate: retestDate,
          scheduledTime: data.newScheduledTime || asg.scheduledTime,
          durationMinutes: asg.durationMinutes,
          priority: 'Critical',
          instructions: `RETEST REQUIRED: ${data.failureReason || ''} Corrective Action: ${data.correctiveAction || ''}`,
          status: 'Retest In Progress',
          active: true,
          createdAt: now,
          updatedAt: now,
        };

        this.db.assignments.push(retestAssignment);
        cas.activeAssignmentId = retestAssignment.id;
        approval.retestAssignmentId = retestAssignment.id;
      }

      this.notifyUser(
        asg.assignedToUserId,
        'Test Result: Failed',
        `Test for ${asg.equipmentTag} (${asg.atpCode}) was evaluated as FAIL. Reason: ${data.failureReason || 'Non-compliance'}`,
        'approval'
      );
    } else if (data.decision === 'Reschedule') {
      asg.status = 'Rescheduled';
      if (data.newScheduledDate) {
        asg.scheduledDate = data.newScheduledDate;
      }
      if (data.newScheduledTime) {
        asg.scheduledTime = data.newScheduledTime;
      }
      asg.updatedAt = now;

      this.notifyUser(
        asg.assignedToUserId,
        'Test Rescheduled',
        `Test for ${asg.equipmentTag} (${asg.atpCode}) has been rescheduled to ${asg.scheduledDate} at ${asg.scheduledTime}.`,
        'retest'
      );
    } else if (data.decision === 'Return for Correction') {
      asg.status = 'Returned for Correction';
      asg.updatedAt = now;

      if (exec) {
        exec.status = 'Draft';
      }

      this.notifyUser(
        asg.assignedToUserId,
        'Test Returned for Correction',
        `Evidence for ${asg.equipmentTag} was returned for correction. Remarks: ${data.remarks}`,
        'approval'
      );
    }

    this.db.approvals.push(approval);
    this.logAudit(
      adminUser,
      'APPROVE_DECISION',
      'AdminApproval',
      approval.id,
      `Decision: ${data.decision} for ${asg.equipmentTag} (${asg.atpCode}). Remarks: ${data.remarks}`
    );

    this.persist();

    realtimeHub.broadcast('approval:decided', { approval, assignment: asg, retestAssignment });
    return { approval, assignment: asg, retestAssignment };
  }

  // ==========================================
  // Notifications Helper
  // ==========================================
  private notifyAdmin(title: string, message: string, type: NotificationItem['type'], assignmentId?: string) {
    const admins = this.db.users.filter((u) => u.role === 'admin' && u.active);
    const now = new Date().toISOString();
    for (const adm of admins) {
      const nt: NotificationItem = {
        id: `nt-${Date.now()}-${Math.floor(Math.random() * 100)}`,
        userId: adm.id,
        title,
        message,
        type,
        assignmentId,
        link: '/review',
        read: false,
        createdAt: now,
      };
      this.db.notifications.unshift(nt);
    }
  }

  private notifyUser(userId: string, title: string, message: string, type: NotificationItem['type']) {
    const nt: NotificationItem = {
      id: `nt-${Date.now()}-${Math.floor(Math.random() * 100)}`,
      userId,
      title,
      message,
      type,
      link: '/tasks',
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.db.notifications.unshift(nt);
  }

  public getNotificationsForUser(userId: string): NotificationItem[] {
    return this.db.notifications.filter((n) => n.userId === userId).slice(0, 50);
  }

  public markNotificationAsRead(userId: string, notificationId: string): boolean {
    const item = this.db.notifications.find((n) => n.id === notificationId && n.userId === userId);
    if (item) {
      item.read = true;
      this.persist();
      return true;
    }
    return false;
  }

  public markAllNotificationsAsRead(userId: string): boolean {
    this.db.notifications.filter((n) => n.userId === userId).forEach((n) => (n.read = true));
    this.persist();
    return true;
  }

  // ==========================================
  // Queries & Project Management (Admin CRUD)
  // ==========================================
  public getProjects(): Project[] {
    return this.db.projects;
  }

  public createProject(
    adminUser: User,
    data: {
      name: string;
      code: string;
      description?: string;
      client?: string;
      location?: string;
      startDate?: string;
      targetCompletionDate?: string;
      leadCommissioningAgent?: string;
    }
  ): Project {
    const now = new Date().toISOString();
    const id = `prj-${Date.now()}`;
    const newProject: Project = {
      id,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      description: data.description?.trim() || `${data.name.trim()} MEP Testing & Commissioning`,
      client: data.client?.trim() || 'Client',
      location: data.location?.trim() || 'Site Location',
      status: 'Active',
      archived: false,
      startDate: data.startDate || now.split('T')[0],
      targetCompletionDate: data.targetCompletionDate || '2026-12-31',
      leadCommissioningAgent: data.leadCommissioningAgent || adminUser.fullName,
      createdAt: now,
    };

    // Single building created for the project (single-building requirement)
    const singleBuilding: BuildingArea = {
      id: `bld-${Date.now()}`,
      projectId: newProject.id,
      name: `${newProject.name} Building`,
      code: `${newProject.code}-BLD`,
      floorCount: 1,
    };

    this.db.projects.push(newProject);
    this.db.buildings.push(singleBuilding);
    this.logAudit(adminUser, 'CREATE_PROJECT', 'Project', newProject.id, `Created project ${newProject.name} (${newProject.code})`);
    this.persist();
    return newProject;
  }

  public updateProject(
    adminUser: User,
    projectId: string,
    data: {
      name?: string;
      code?: string;
      description?: string;
      client?: string;
      location?: string;
      status?: 'Active' | 'On Hold' | 'Completed' | 'Archived';
      startDate?: string;
      targetCompletionDate?: string;
      leadCommissioningAgent?: string;
    }
  ): Project {
    const project = this.db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found');

    if (data.name !== undefined) project.name = data.name.trim();
    if (data.code !== undefined) project.code = data.code.trim().toUpperCase();
    if (data.description !== undefined) project.description = data.description.trim();
    if (data.client !== undefined) project.client = data.client.trim();
    if (data.location !== undefined) project.location = data.location.trim();
    if (data.status !== undefined) project.status = data.status;
    if (data.startDate !== undefined) project.startDate = data.startDate;
    if (data.targetCompletionDate !== undefined) project.targetCompletionDate = data.targetCompletionDate;
    if (data.leadCommissioningAgent !== undefined) project.leadCommissioningAgent = data.leadCommissioningAgent;

    // Update single building name to match project
    if (data.name) {
      const bld = this.db.buildings.find((b) => b.projectId === projectId);
      if (bld) {
        bld.name = `${project.name} Building`;
        bld.code = `${project.code}-BLD`;
      }
      this.db.assignments.filter((a) => a.projectId === projectId).forEach((a) => {
        a.projectName = project.name;
        if (bld) a.buildingName = bld.name;
      });
      this.db.casActivities.filter((c) => c.projectId === projectId).forEach((c) => {
        if (bld) c.buildingName = bld.name;
      });
    }

    this.logAudit(adminUser, 'UPDATE_PROJECT', 'Project', project.id, `Updated project ${project.name} (${project.code})`);
    this.persist();
    return project;
  }

  public deleteProject(adminUser: User, projectId: string): boolean {
    const index = this.db.projects.findIndex((p) => p.id === projectId);
    if (index === -1) throw new Error('Project not found');
    const project = this.db.projects[index];

    // Remove project and its associated building, equipment, cas, assignments
    this.db.projects.splice(index, 1);
    this.db.buildings = this.db.buildings.filter((b) => b.projectId !== projectId);
    this.db.equipment = this.db.equipment.filter((e) => e.projectId !== projectId);
    this.db.casActivities = this.db.casActivities.filter((c) => c.projectId !== projectId);
    this.db.assignments = this.db.assignments.filter((a) => a.projectId !== projectId);

    this.logAudit(adminUser, 'DELETE_PROJECT', 'Project', projectId, `Deleted project ${project.name} (${project.code})`);
    this.persist();
    return true;
  }

  public getBuildings(projectId?: string): BuildingArea[] {
    if (projectId) return this.db.buildings.filter((b) => b.projectId === projectId);
    return this.db.buildings;
  }

  public getEquipment(query?: { projectId?: string; discipline?: string; search?: string }): EquipmentItem[] {
    let list = this.db.equipment;
    if (query?.projectId && query.projectId !== 'All') list = list.filter((e) => e.projectId === query.projectId);
    if (query?.discipline && query.discipline !== 'All') {
      list = list.filter((e) => e.discipline === query.discipline);
    }
    if (query?.search) {
      const s = query.search.toLowerCase();
      list = list.filter((e) => e.tag.toLowerCase().includes(s) || e.name.toLowerCase().includes(s));
    }

    const projectsMap = new Map(this.db.projects.map((p) => [p.id, p.name]));

    return list.map((eq) => {
      const eqAssignments = this.db.assignments.filter(
        (a) => a.equipmentId === eq.id && a.active && a.status !== 'Cancelled'
      );
      const phases = eq.atpPhases && eq.atpPhases.length > 0 ? eq.atpPhases : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];

      const atpStatusMap: Record<string, 'Passed' | 'Failed' | 'Testing' | 'Planned'> = {};
      let passedCount = 0;

      for (const p of phases) {
        const asgForPhase = eqAssignments.filter((a) => a.atpCode === p);
        if (asgForPhase.some((a) => a.status === 'Completed–Pass')) {
          atpStatusMap[p] = 'Passed';
          passedCount++;
        } else if (asgForPhase.some((a) => a.status === 'Failed' || a.status === 'Returned for Correction')) {
          atpStatusMap[p] = 'Failed';
        } else if (
          asgForPhase.some(
            (a) =>
              a.status === 'In Progress' ||
              a.status === 'Submitted for Review' ||
              a.status === 'Accepted' ||
              a.status === 'Assigned'
          )
        ) {
          atpStatusMap[p] = 'Testing';
        } else {
          atpStatusMap[p] = 'Planned';
        }
      }

      const totalPhases = phases.length;
      const progressPercent = totalPhases > 0 ? Math.round((passedCount / totalPhases) * 100) : 0;

      let currentStatus: 'Planned' | 'Testing' | 'Passed' | 'Failed' = 'Planned';
      if (Object.values(atpStatusMap).includes('Failed')) {
        currentStatus = 'Failed';
      } else if (Object.values(atpStatusMap).includes('Testing')) {
        currentStatus = 'Testing';
      } else if (passedCount > 0 && passedCount === totalPhases) {
        currentStatus = 'Passed';
      } else if (passedCount > 0) {
        currentStatus = 'Testing';
      } else {
        currentStatus = 'Planned';
      }

      return {
        ...eq,
        projectName: eq.projectName || projectsMap.get(eq.projectId) || 'Project',
        atpPhases: phases,
        atpStatusMap,
        passedPhases: passedCount,
        totalPhases,
        progressPercent,
        status: currentStatus,
      };
    });
  }

  public getEquipmentById(equipmentId: string): { equipment: EquipmentItem; cas: CASActivity[]; assignments: TaskAssignment[] } | null {
    const enrichedList = this.getEquipment();
    const eq = enrichedList.find((e) => e.id === equipmentId) || this.db.equipment.find((e) => e.id === equipmentId);
    if (!eq) return null;
    const cas = this.db.casActivities.filter((c) => c.equipmentId === equipmentId);
    const assignments = this.db.assignments.filter((a) => a.equipmentId === equipmentId);
    return { equipment: eq, cas, assignments };
  }

  public getCASActivities(query?: {
    projectId?: string;
    discipline?: string;
    atpCode?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): { items: CASActivity[]; total: number } {
    let list = this.db.casActivities;
    if (query?.projectId && query.projectId !== 'All') list = list.filter((c) => c.projectId === query.projectId);
    if (query?.discipline && query.discipline !== 'All') {
      list = list.filter((c) => c.discipline === query.discipline);
    }
    if (query?.atpCode && query.atpCode !== 'All') {
      list = list.filter((c) => c.atpCode === query.atpCode);
    }
    if (query?.search) {
      const s = query.search.toLowerCase();
      list = list.filter((c) =>
        (c.activityNumber && c.activityNumber.toLowerCase().includes(s)) ||
        c.equipmentTag.toLowerCase().includes(s) ||
        c.equipmentName.toLowerCase().includes(s) ||
        (c.description && c.description.toLowerCase().includes(s))
      );
    }
    const total = list.length;
    const offset = query?.offset || 0;
    const limit = query?.limit || 100;
    return { items: list.slice(offset, offset + limit), total };
  }

  public getAssignments(user: User, filters?: { status?: string; discipline?: string }): TaskAssignment[] {
    let list = this.db.assignments;

    // Team members see ONLY their own assigned work
    if (user.role !== 'admin') {
      list = list.filter((a) => a.assignedToUserId === user.id);
    }

    if (filters?.status && filters.status !== 'All') {
      list = list.filter((a) => a.status === filters.status);
    }
    if (filters?.discipline && filters.discipline !== 'All') {
      list = list.filter((a) => a.discipline === filters.discipline);
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getAssignmentById(id: string): { assignment: TaskAssignment; execution?: TestExecution; checklist?: Checklist; approval?: AdminApproval } | null {
    const asg = this.db.assignments.find((a) => a.id === id);
    if (!asg) return null;
    const exec = this.db.executions.find((e) => e.assignmentId === id);
    let chk = this.db.checklists.find((c) => c.id === asg.checklistId);
    if (!chk) {
      chk = this.db.checklists.find((c) => c.atpCode === asg.atpCode && c.discipline === asg.discipline) ||
            this.db.checklists.find((c) => c.atpCode === asg.atpCode) ||
            this.db.checklists[0];
    }
    const app = this.db.approvals.find((a) => a.assignmentId === id);
    return { assignment: asg, execution: exec, checklist: chk, approval: app };
  }

  public getChecklists(): Checklist[] {
    return this.db.checklists;
  }

  public createChecklist(adminUser: User, chk: Omit<Checklist, 'id' | 'createdAt'>): Checklist {
    const newChk: Checklist = {
      ...chk,
      id: `chk-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    this.db.checklists.push(newChk);
    this.logAudit(adminUser, 'CREATE_CHECKLIST', 'Checklist', newChk.id, `Created ${newChk.title} (${newChk.revision})`);
    this.persist();
    realtimeHub.broadcast('checklist:created', { checklist: newChk });
    return newChk;
  }

  public updateChecklist(adminUser: User, checklistId: string, updates: Partial<Checklist>): Checklist {
    const chk = this.db.checklists.find((c) => c.id === checklistId);
    if (!chk) throw new Error('Checklist not found');

    if (updates.title) chk.title = updates.title.trim();
    if (updates.code) chk.code = updates.code.trim();
    if (updates.discipline) chk.discipline = updates.discipline;
    if (updates.atpCode) chk.atpCode = updates.atpCode;
    if (updates.atpSubType !== undefined) chk.atpSubType = updates.atpSubType;
    if (updates.equipmentTypeName) chk.equipmentTypeName = updates.equipmentTypeName.trim();
    if (updates.revision) chk.revision = updates.revision.trim();
    if (updates.items) chk.items = updates.items;
    if (updates.archived !== undefined) chk.archived = updates.archived;

    this.logAudit(adminUser, 'UPDATE_CHECKLIST', 'Checklist', chk.id, `Updated ${chk.title} (${chk.code})`);
    this.persist();
    realtimeHub.broadcast('checklist:updated', { checklist: chk });
    return chk;
  }

  public deleteChecklist(adminUser: User, checklistId: string): { success: boolean; message: string } {
    const idx = this.db.checklists.findIndex((c) => c.id === checklistId);
    if (idx === -1) throw new Error('Checklist not found');
    const chk = this.db.checklists[idx];

    // Check if any active assignments are using this checklist
    const inUse = this.db.assignments.some(
      (a) => a.checklistId === checklistId && a.active && a.status !== 'Completed–Pass' && a.status !== 'Cancelled'
    );
    if (inUse) {
      throw new Error(
        `Cannot delete checklist "${chk.title}" because it is currently attached to active field tasks. Please complete or reassign those tasks first.`
      );
    }

    this.db.checklists.splice(idx, 1);
    this.logAudit(adminUser, 'DELETE_CHECKLIST', 'Checklist', checklistId, `Deleted ${chk.title} (${chk.code})`);
    this.persist();
    realtimeHub.broadcast('checklist:deleted', { checklistId });
    return { success: true, message: `Checklist "${chk.title}" successfully removed.` };
  }

  public getAuditLog(limit = 100): AuditLogEntry[] {
    return this.db.auditLog.slice(0, limit);
  }

  public logAudit(user: User, action: string, entityType: string, entityId: string, details: string) {
    const entry: AuditLogEntry = {
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      userId: user.id,
      username: user.username,
      role: user.role,
      action,
      entityType,
      entityId,
      details,
      timestamp: new Date().toISOString(),
    };
    this.db.auditLog.unshift(entry);
  }

  // ==========================================
  // CAS Master Schedule CRUD & Equipment Sync
  // ==========================================
  public createCASActivity(
    adminUser: User,
    data: {
      projectId?: string;
      activityNumber?: string;
      equipmentTag: string;
      equipmentName: string;
      discipline: DisciplineType;
      system: string;
      buildingName?: string;
      atpCode: ATPCode;
      atpSubType?: ATPSubType;
      phaseName?: string;
      description?: string;
      plannedStartDate?: string;
      plannedFinishDate?: string;
      plannedDate?: string;
    }
  ): CASActivity {
    const now = new Date().toISOString();
    const projectId = data.projectId || this.db.projects[0]?.id || 'prj-01';
    const project = this.db.projects.find((p) => p.id === projectId);
    const tag = data.equipmentTag.trim().toUpperCase();
    const name = data.equipmentName.trim();

    // Check if equipment already exists in this project
    let eq = this.db.equipment.find(
      (e) => e.projectId === projectId && e.tag.toUpperCase() === tag
    );

    if (!eq) {
      // Auto-add to Equipment Dictionary as requested!
      eq = {
        id: `eq-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        projectId,
        projectName: project?.name || 'Current Project',
        buildingId: `bld-${Date.now()}`,
        equipmentTypeId: 'eq-type-custom',
        buildingName: data.buildingName || 'Building Zone 1',
        discipline: data.discipline,
        system: data.system,
        tag,
        name,
        serialNumber: `SN-2026-${tag}`,
        location: `${data.buildingName || 'Building Zone 1'}, Level 1`,
        status: 'Planned',
        atpPhases: [data.atpCode],
        createdAt: now,
      };
      this.db.equipment.unshift(eq);
      this.logAudit(adminUser, 'CREATE_EQUIPMENT', 'EquipmentItem', eq.id, `Created equipment unit ${tag} via CAS schedule`);
      realtimeHub.broadcast('equipment:created', { equipment: eq });
    } else {
      // Ensure ATP phase is listed
      if (!eq.atpPhases) eq.atpPhases = [];
      if (!eq.atpPhases.includes(data.atpCode)) {
        eq.atpPhases.push(data.atpCode);
        realtimeHub.broadcast('equipment:updated', { equipment: eq });
      }
    }

    // Generate Activity Number as CAS#<N>
    const nextNum = this.db.casActivities.length + 1;
    const actNumber = data.activityNumber?.trim() || `CAS#${nextNum}`;

    const newCas: CASActivity = {
      id: `cas-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      activityNumber: actNumber,
      projectId,
      equipmentId: eq.id,
      equipmentTag: tag,
      equipmentName: name,
      discipline: data.discipline,
      system: data.system,
      buildingName: data.buildingName || eq.buildingName || 'Building Zone 1',
      atpCode: data.atpCode,
      atpSubType: data.atpSubType || null,
      phaseName: data.phaseName || `${data.atpCode} Testing & Commissioning`,
      description: data.description || `${data.atpCode} verification for ${name} (${tag})`,
      plannedStartDate: data.plannedStartDate || data.plannedDate || '2026-10-01',
      plannedFinishDate: data.plannedFinishDate || data.plannedDate || '2026-10-05',
      plannedDate: data.plannedDate || data.plannedStartDate || '2026-10-01',
      status: 'Planned',
      createdAt: now,
    };

    this.db.casActivities.push(newCas);
    this.logAudit(
      adminUser,
      'CREATE_CAS',
      'CASActivity',
      newCas.id,
      `Created CAS activity ${newCas.activityNumber} for ${tag} (${data.atpCode})`
    );
    this.persist();

    realtimeHub.broadcast('cas:created', { cas: newCas });
    return newCas;
  }

  public updateCASActivity(
    adminUser: User,
    id: string,
    data: {
      activityNumber?: string;
      equipmentTag?: string;
      equipmentName?: string;
      discipline?: DisciplineType;
      system?: string;
      buildingName?: string;
      atpCode?: ATPCode;
      atpSubType?: ATPSubType;
      phaseName?: string;
      description?: string;
      plannedStartDate?: string;
      plannedFinishDate?: string;
      plannedDate?: string;
      status?: CASActivity['status'];
    }
  ): CASActivity {
    const cas = this.db.casActivities.find((c) => c.id === id);
    if (!cas) throw new Error('CAS Activity not found');

    const oldTag = cas.equipmentTag;

    if (data.activityNumber) cas.activityNumber = data.activityNumber.trim();
    if (data.equipmentTag) cas.equipmentTag = data.equipmentTag.trim().toUpperCase();
    if (data.equipmentName) cas.equipmentName = data.equipmentName.trim();
    if (data.discipline) cas.discipline = data.discipline;
    if (data.system) cas.system = data.system;
    if (data.buildingName) cas.buildingName = data.buildingName;
    if (data.atpCode) cas.atpCode = data.atpCode;
    if (data.atpSubType !== undefined) cas.atpSubType = data.atpSubType;
    if (data.phaseName) cas.phaseName = data.phaseName;
    if (data.description) cas.description = data.description;
    if (data.plannedStartDate) cas.plannedStartDate = data.plannedStartDate;
    if (data.plannedFinishDate) cas.plannedFinishDate = data.plannedFinishDate;
    if (data.plannedDate) cas.plannedDate = data.plannedDate;
    if (data.status) cas.status = data.status;

    // Synchronize updates with Equipment Dictionary as requested!
    const eq = this.db.equipment.find(
      (e) => (e.id === cas.equipmentId || e.tag.toUpperCase() === oldTag.toUpperCase()) && e.projectId === cas.projectId
    );
    if (eq) {
      if (data.equipmentTag) eq.tag = data.equipmentTag.trim().toUpperCase();
      if (data.equipmentName) eq.name = data.equipmentName.trim();
      if (data.discipline) eq.discipline = data.discipline;
      if (data.system) eq.system = data.system;
      if (data.buildingName) eq.buildingName = data.buildingName;
      realtimeHub.broadcast('equipment:updated', { equipment: eq });
    }

    // Update any linked active task assignments
    const linkedAsgs = this.db.assignments.filter((a) => a.casActivityId === cas.id);
    for (const a of linkedAsgs) {
      if (data.equipmentTag) a.equipmentTag = data.equipmentTag.trim().toUpperCase();
      if (data.equipmentName) a.equipmentName = data.equipmentName.trim();
      if (data.discipline) a.discipline = data.discipline;
      if (data.atpCode) a.atpCode = data.atpCode;
      if (data.atpSubType !== undefined) a.atpSubType = data.atpSubType;
    }

    this.logAudit(adminUser, 'UPDATE_CAS', 'CASActivity', cas.id, `Updated CAS activity ${cas.activityNumber} (${cas.equipmentTag})`);
    this.persist();

    realtimeHub.broadcast('cas:updated', { cas });
    return cas;
  }

  public deleteCASActivity(adminUser: User, id: string): { success: boolean; message: string } {
    const idx = this.db.casActivities.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error('CAS Activity not found');
    const cas = this.db.casActivities[idx];

    // Remove any assignments linked to this CAS activity
    const linkedAsgs = this.db.assignments.filter((a) => a.casActivityId === id);
    for (const a of linkedAsgs) {
      try {
        this.deleteAssignment(adminUser, a.id);
      } catch (err) {
        // Continue cleanup
      }
    }

    const eqTag = cas.equipmentTag.toUpperCase();
    const projectId = cas.projectId;

    this.db.casActivities.splice(idx, 1);

    // Sync with Equipment Dictionary: Check if equipment has any remaining CAS activities
    const remainingCas = this.db.casActivities.filter(
      (c) => c.equipmentTag.toUpperCase() === eqTag && c.projectId === projectId
    );

    const eqIdx = this.db.equipment.findIndex(
      (e) => (e.id === cas.equipmentId || e.tag.toUpperCase() === eqTag) && e.projectId === projectId
    );

    if (eqIdx !== -1) {
      if (remainingCas.length === 0) {
        // If all CAS activities are deleted, remove from Equipment Dictionary
        const removedEq = this.db.equipment.splice(eqIdx, 1)[0];
        this.logAudit(adminUser, 'DELETE_EQUIPMENT', 'EquipmentItem', removedEq.id, `Removed ${removedEq.tag} as all CAS activities were deleted`);
        realtimeHub.broadcast('equipment:deleted', { equipmentId: removedEq.id });
      } else {
        // Update remaining required phases on equipment
        const eq = this.db.equipment[eqIdx];
        eq.atpPhases = Array.from(new Set(remainingCas.map((c) => c.atpCode)));
        realtimeHub.broadcast('equipment:updated', { equipment: eq });
      }
    }

    this.logAudit(adminUser, 'DELETE_CAS', 'CASActivity', cas.id, `Deleted CAS activity ${cas.activityNumber || cas.id} (${cas.equipmentTag})`);
    this.persist();

    realtimeHub.broadcast('cas:deleted', { casId: id });
    return { success: true, message: `CAS activity ${cas.activityNumber || id} successfully deleted.` };
  }

  // Batch import CAS activities with duplicate detection & auto-equipment sync
  public importCASActivities(
    adminUser: User,
    activities: Partial<CASActivity>[]
  ): { addedCount: number; duplicateCount: number } {
    let addedCount = 0;
    let duplicateCount = 0;
    const now = new Date().toISOString();
    const defaultProjectId = adminUser.primaryProjectId || (adminUser.projectIds && adminUser.projectIds[0]) || 'prj-01';

    for (const raw of activities) {
      const eqTag = (raw.equipmentTag || '').trim().toUpperCase();
      if (!eqTag) continue;

      const actProjectId = raw.projectId || defaultProjectId;
      const atpCode = (raw.atpCode || 'ATP-02') as ATPCode;
      const atpSubType = raw.atpSubType || null;

      // Duplicate detection
      const exists = this.db.casActivities.some(
        (c) =>
          c.projectId === actProjectId &&
          c.equipmentTag.toUpperCase() === eqTag &&
          c.atpCode === atpCode &&
          (c.atpSubType || null) === atpSubType
      );

      if (exists) {
        duplicateCount++;
      } else {
        const discipline = (raw.discipline || 'Mechanical') as DisciplineType;
        const system = raw.system || (discipline === 'Electrical' ? 'Electrical Distribution' : discipline === 'ICT' ? 'Building Management System' : 'HVAC Distribution');
        const buildingName = raw.buildingName || 'Main Building';
        const description = raw.description || `${atpCode} commissioning for ${eqTag}`;
        const plannedStartDate = raw.plannedStartDate || raw.plannedDate || now.split('T')[0];
        const plannedFinishDate = raw.plannedFinishDate || raw.plannedDate || new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0];

        // Ensure equipment exists in Equipment Dictionary
        let eq = this.db.equipment.find(
          (e) => e.projectId === actProjectId && e.tag.toUpperCase() === eqTag
        );
        if (!eq) {
          eq = {
            id: `eq-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            projectId: actProjectId,
            projectName: this.db.projects.find((p) => p.id === actProjectId)?.name || 'Project',
            buildingId: this.db.buildings.find((b) => b.projectId === actProjectId)?.id || 'bld-01',
            buildingName,
            equipmentTypeId: 'eq-type-import',
            typeName: raw.equipmentName || eqTag,
            tag: eqTag,
            name: raw.equipmentName || eqTag,
            serialNumber: `SN-${eqTag}`,
            discipline,
            system,
            location: raw.buildingName || 'Facility Area',
            floor: 'Level 1',
            atpPhases: [atpCode],
            requiredPhases: [atpCode],
            status: 'Planned',
            atpStatusMap: { [atpCode]: 'Planned' },
            passedPhases: 0,
            totalPhases: 1,
            progressPercent: 0,
            createdAt: now,
          };
          this.db.equipment.push(eq);
          realtimeHub.broadcast('equipment:created', { equipment: eq });
        } else {
          if (!eq.atpPhases) eq.atpPhases = [];
          if (!eq.atpPhases.includes(atpCode)) {
            eq.atpPhases.push(atpCode);
            realtimeHub.broadcast('equipment:updated', { equipment: eq });
          }
        }

        const newAct: CASActivity = {
          id: `cas-${this.db.casActivities.length + 1}`,
          projectId: actProjectId,
          equipmentId: eq.id,
          equipmentTag: eqTag,
          equipmentName: raw.equipmentName || eq.name || eqTag,
          discipline,
          system,
          buildingName,
          atpCode,
          atpSubType: atpSubType as any,
          phaseName: raw.phaseName || `${atpCode} Testing & Commissioning`,
          activityNumber: raw.activityNumber || `CAS#${this.db.casActivities.length + 1000}`,
          description,
          plannedStartDate,
          plannedFinishDate,
          plannedDate: plannedStartDate,
          status: 'Planned',
          createdAt: now,
        };
        this.db.casActivities.push(newAct);
        addedCount++;
      }
    }

    this.logAudit(
      adminUser,
      'IMPORT_CAS',
      'CASActivity',
      'batch',
      `Imported ${addedCount} activities, skipped ${duplicateCount} duplicates`
    );
    this.persist();
    realtimeHub.broadcast('system:sync', { type: 'cas_import', addedCount });
    return { addedCount, duplicateCount };
  }
}

export const dbService = new DatabaseService();
