"""Suppression de la colonne calculée student.average.

La moyenne est désormais toujours calculée depuis les notes à la volée.

Revision ID: 7a1c9e4d2b10
Revises: 32b40d7d1b36
Create Date: 2026-12-21
"""
from alembic import op
import sqlalchemy as sa


revision = "7a1c9e4d2b10"
down_revision = "32b40d7d1b36"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("student", schema=None) as batch_op:
        batch_op.drop_column("average")


def downgrade():
    with op.batch_alter_table("student", schema=None) as batch_op:
        batch_op.add_column(sa.Column("average", sa.Float(), nullable=True))
