from pathlib import Path

from alembic import op

revision = "reporting"
down_revision = "7238dc367491"


def views():
    postgres = op.get_bind().dialect.name == "postgresql"
    path = Path(__file__).resolve().parents[2] / ("reports_pg.sql" if postgres else "reports.sql")
    return path.read_text().strip().rstrip(";").split(";")


def upgrade():
    for view in views():
        op.execute(view)


def downgrade():
    for view in reversed(views()):
        op.execute("DROP VIEW " + view.split()[2])
