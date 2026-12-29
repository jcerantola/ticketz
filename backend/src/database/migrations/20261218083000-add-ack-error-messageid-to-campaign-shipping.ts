import { QueryInterface, QueryOptions, DataTypes } from "sequelize";

const INDEX_NAME = "idx_campaign_shipping_message_id";

export default {
  up: (queryInterface: QueryInterface) => {
    return queryInterface.sequelize.transaction(async transaction => {
      const options: QueryOptions = { transaction };
      const table = await queryInterface.describeTable(
        "CampaignShipping",
        options
      );

      if (!table.ack) {
        await queryInterface.addColumn(
          "CampaignShipping",
          "ack",
          { type: DataTypes.INTEGER, allowNull: true, defaultValue: 0 },
          options
        );
      }
      if (!table.error) {
        await queryInterface.addColumn(
          "CampaignShipping",
          "error",
          { type: DataTypes.JSONB, allowNull: true },
          options
        );
      }
      if (!table.messageId) {
        await queryInterface.addColumn(
          "CampaignShipping",
          "messageId",
          { type: DataTypes.STRING, allowNull: true },
          options
        );
      }

      const indexes = (await queryInterface.showIndex(
        "CampaignShipping",
        options
      )) as Array<{ name: string }>;
      if (!indexes.some(index => index.name === INDEX_NAME)) {
        await queryInterface.addIndex("CampaignShipping", ["messageId"], {
          name: INDEX_NAME,
          transaction
        });
      }
    });
  },

  down: (queryInterface: QueryInterface) => {
    return queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeIndex("CampaignShipping", INDEX_NAME, {
        transaction
      });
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
