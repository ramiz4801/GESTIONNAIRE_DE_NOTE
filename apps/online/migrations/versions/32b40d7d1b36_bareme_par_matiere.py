"""bareme par matiere

Revision ID: 32b40d7d1b36
Revises: 0001_baseline
Create Date: 2026-12-02 07:30:34.820643

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '32b40d7d1b36'
down_revision = '0001_baseline'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('subject', schema=None) as batch_op:
        batch_op.add_column(sa.Column('scale', sa.Integer(), nullable=False, server_default='20'))
        batch_op.drop_column('coefficient')


def downgrade():
    with op.batch_alter_table('subject', schema=None) as batch_op:
        batch_op.add_column(sa.Column('coefficient', sa.FLOAT(), nullable=False, server_default='1.0'))
        batch_op.drop_column('scale')
