import { QueryInterface, DataTypes } from "sequelize";

export default {
  up: (queryInterface: QueryInterface) => {
    return queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "CampaignShipping",
        "ack",
        {
          type: DataTypes.INTEGER,
          allowNull: true,
          defaultValue: 0
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "CampaignShipping",
        "error",
        {
          type: DataTypes.JSONB,
          allowNull: true
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "CampaignShipping",
        "messageId",
        {
          type: DataTypes.STRING,
          allowNull: true
        },
        { transaction }
      );
      await queryInterface.addIndex("CampaignShipping", ["messageId"], {
        name: "idx_campaign_shipping_message_id",
        transaction
      });
    });
  },

  down: (queryInterface: QueryInterface) => {
    return queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeIndex(
        "CampaignShipping",
        "idx_campaign_shipping_message_id",
        { transaction }
      );
      await queryInterface.removeColumn("CampaignShipping", "messageId", {
        transaction
      });
      await queryInterface.removeColumn("CampaignShipping", "error", {
        transaction
      });
      await queryInterface.removeColumn("CampaignShipping", "ack", {
        transaction
      });
    });
  }
};
