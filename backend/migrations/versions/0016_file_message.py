"""file versions sent with a message

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("file_versions", sa.Column("message_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_file_versions_message_id",
        "file_versions",
        "messages",
        ["message_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_file_versions_message_id", "file_versions", ["message_id"])


def downgrade() -> None:
    op.drop_index("ix_file_versions_message_id", table_name="file_versions")
    op.drop_constraint("fk_file_versions_message_id", "file_versions", type_="foreignkey")
    op.drop_column("file_versions", "message_id")
