"""Create a new workspace schema alongside the legacy tables, once.

The old tables remain unmodified. A committed root workspace is the marker.
A crash before commit can leave empty tables, never a partial live workspace.
"""
from sqlalchemy import text
from app.database import Base, engine, SessionLocal
from app.spaces import Workspace,scope
from app.models import User

def _seed_workspace_defaults(conn, workspace_id):
    """Backfill new master defaults in one workspace without touching its operations."""
    from app.bootstrap import seed_defaults
    with SessionLocal(bind=conn,join_transaction_mode='rollback_only') as db:
        scope(db,workspace_id)
        seed_defaults(db)
        db.flush()
        db.commit()

def _seed_all_workspace_defaults(conn):
    for row in conn.exec_driver_sql('SELECT id FROM ws_spaces ORDER BY id').all():
        _seed_workspace_defaults(conn,row[0])

def initialize_spaces(isolated):
    if isolated:
        from app.bootstrap import bootstrap_system
        Base.metadata.create_all(bind=engine)
        with SessionLocal() as db:
            scope(db,1)
            if not db.get(Workspace,1):
                db.add(Workspace(id=1,name="Main workspace",owner="admin",active=True))
                db.flush()
            bootstrap_system(db)
        return
    with engine.connect() as conn:
        sql=conn.exec_driver_sql
        if sql("SELECT version_num FROM alembic_version").scalar_one()!='0004_operation_expiry':
            raise RuntimeError('Unexpected schema version')
        if sql("SELECT GET_LOCK('ht_workspace_upgrade_v1',25)").scalar()!=1:
            raise RuntimeError('Workspace upgrade busy')
        try:
            conn.commit()
            Base.metadata.create_all(bind=conn)
            conn.commit()
            with conn.begin():
                if sql('SELECT id FROM ws_spaces WHERE id=1').first():
                    if sql("SELECT COUNT(*) FROM ws_users u JOIN ws_roles r ON u.role_id=r.id WHERE u.id=1 AND u.workspace_id=1 AND u.username='admin' AND r.code='ADMIN'").scalar()!=1:
                        raise RuntimeError('Missing owner')
                    _seed_all_workspace_defaults(conn)
                    return
                if sql("SELECT COUNT(*) FROM users u JOIN roles r ON r.id=u.role_id WHERE r.code='ADMIN'").scalar()!=1 or not sql("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=1 AND r.code='ADMIN' AND u.username='admin' AND u.status='ACTIVE' FOR UPDATE").first():
                    raise RuntimeError('Owner review required')
                sql("INSERT INTO ws_spaces (id,name,owner,active) VALUES (1,'Main workspace','admin',1)")
                for table in Base.metadata.sorted_tables:
                    if table.name=='ws_spaces': continue
                    assert table.name.startswith('ws_')
                    # Names are constants from our ORM metadata. Copy IDs and original hashes verbatim.
                    original=table.name[3:]
                    names=','.join('`'+c.name+'`' for c in table.c if c.name!='workspace_id')
                    extra=',workspace_id' if 'workspace_id' in table.c else ''
                    value=',1' if extra else ''
                    sql(f'INSERT INTO `{table.name}` ({names}{extra}) SELECT {names}{value} FROM `{original}`')
                    if sql(f'SELECT COUNT(*) FROM `{table.name}`').scalar()!=sql(f'SELECT COUNT(*) FROM `{original}`').scalar():
                        raise RuntimeError('Workspace copy count mismatch')
                _seed_all_workspace_defaults(conn)
                sql("INSERT INTO ws_audit_logs (workspace_id,username,action,entity_type,entity_id,reason,created_at) VALUES (1,'system','WORKSPACES_ENABLED','WORKSPACE','1','Original administrator retained as master.',UTC_TIMESTAMP())")
        finally:
            if conn.in_transaction(): conn.rollback()
            sql("SELECT RELEASE_LOCK('ht_workspace_upgrade_v1')")
