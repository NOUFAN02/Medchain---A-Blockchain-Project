// Registered here as well as in hardhat.config.cjs: on Windows a differently
// cased drive letter can load a second chai instance for the test files.
require("@nomicfoundation/hardhat-chai-matchers");
const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const DAY = 24 * 60 * 60;

async function increaseTime(seconds) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine");
}

function bundle(durationSeconds = DAY) {
  return {
    durationSeconds,
    ephemeralPublicKey: ethers.concat(["0x04", ethers.randomBytes(64)]),
    encryptedFileKey: ethers.randomBytes(48),
    iv: ethers.randomBytes(12),
    salt: ethers.randomBytes(32),
  };
}

describe("MedChain", () => {
  let medchain;
  let owner;
  let hospital;
  let otherHospital;
  let doctor;
  let patient;
  let stranger;

  async function approveHospital(signer, name) {
    await medchain.connect(signer).requestHospitalRegistration(name);
    await medchain.connect(owner).approveHospital(signer.address);
  }

  beforeEach(async () => {
    [owner, hospital, otherHospital, doctor, patient, stranger] = await ethers.getSigners();
    const factory = await ethers.getContractFactory("MedChain");
    medchain = await factory.deploy();
  });

  describe("hospital onboarding", () => {
    it("requires platform-owner approval before a hospital is active", async () => {
      await medchain.connect(hospital).requestHospitalRegistration("City Hospital");
      expect((await medchain.hospitals(hospital.address)).isActive).to.equal(false);
      await expect(medchain.connect(hospital).requestConnection(patient.address))
        .to.be.revertedWith("Not a registered hospital");

      const [admins, names] = await medchain.getPendingHospitals();
      expect(admins).to.deep.equal([hospital.address]);
      expect(names).to.deep.equal(["City Hospital"]);

      await expect(medchain.connect(stranger).approveHospital(hospital.address))
        .to.be.revertedWith("Only the platform owner");
      await medchain.connect(owner).approveHospital(hospital.address);
      expect((await medchain.hospitals(hospital.address)).isActive).to.equal(true);
      expect((await medchain.getPendingHospitals())[0]).to.deep.equal([]);
    });

    it("prevents name squatting and duplicate requests", async () => {
      await medchain.connect(hospital).requestHospitalRegistration("City Hospital");
      await expect(medchain.connect(otherHospital).requestHospitalRegistration("City Hospital"))
        .to.be.revertedWith("Hospital name already taken");
      await expect(medchain.connect(hospital).requestHospitalRegistration("Another"))
        .to.be.revertedWith("Registration already pending");
    });

    it("releases the name when a request is rejected", async () => {
      await medchain.connect(hospital).requestHospitalRegistration("City Hospital");
      await medchain.connect(owner).rejectHospital(hospital.address);
      await medchain.connect(otherHospital).requestHospitalRegistration("City Hospital");
      const [admins] = await medchain.getPendingHospitals();
      expect(admins).to.deep.equal([otherHospital.address]);
    });

    it("lets the owner deactivate a hospital, which ends its connections", async () => {
      await approveHospital(hospital, "City Hospital");
      await medchain.connect(hospital).requestConnection(patient.address);
      await medchain.connect(patient).approveConnection(hospital.address);
      expect(await medchain.isConnectionActive(patient.address, hospital.address)).to.equal(true);
      await medchain.connect(owner).deactivateHospital(hospital.address);
      expect(await medchain.isConnectionActive(patient.address, hospital.address)).to.equal(false);
    });
  });

  describe("doctor credentialing", () => {
    beforeEach(async () => {
      await approveHospital(hospital, "City Hospital");
      await approveHospital(otherHospital, "Lake Clinic");
    });

    it("does not let another hospital overwrite a doctor", async () => {
      await medchain.connect(hospital).registerDoctor("Dr. Rao", "Cardiology", doctor.address);
      await expect(medchain.connect(otherHospital).registerDoctor("Dr. Fake", "Surgery", doctor.address))
        .to.be.revertedWith("Doctor is registered with another hospital");
      const profile = await medchain.doctorProfiles(doctor.address);
      expect(profile.hospitalAdmin).to.equal(hospital.address);
    });

    it("updates a doctor in place without duplicating the directory entry", async () => {
      await medchain.connect(hospital).registerDoctor("Dr. Rao", "Cardiology", doctor.address);
      await medchain.connect(hospital).registerDoctor("Dr. Rao", "Neurology", doctor.address);
      expect(await medchain.getHospitalDoctors(hospital.address)).to.deep.equal([doctor.address]);
      expect((await medchain.doctorProfiles(doctor.address)).specialty).to.equal("Neurology");
    });

    it("frees a removed doctor to join another hospital", async () => {
      await medchain.connect(hospital).registerDoctor("Dr. Rao", "Cardiology", doctor.address);
      await expect(medchain.connect(otherHospital).removeDoctor(doctor.address))
        .to.be.revertedWith("Doctor not in this hospital");
      await medchain.connect(hospital).removeDoctor(doctor.address);
      expect(await medchain.getHospitalDoctors(hospital.address)).to.deep.equal([]);
      await medchain.connect(otherHospital).registerDoctor("Dr. Rao", "Cardiology", doctor.address);
      expect((await medchain.doctorProfiles(doctor.address)).hospitalAdmin).to.equal(otherHospital.address);
    });

    it("rejects hospital wallets as doctors", async () => {
      await expect(medchain.connect(hospital).registerDoctor("Dr. X", "GP", otherHospital.address))
        .to.be.revertedWith("Wallet belongs to a hospital");
    });
  });

  describe("connections", () => {
    beforeEach(async () => {
      await approveHospital(hospital, "City Hospital");
    });

    it("cannot be approved without a request", async () => {
      await expect(medchain.connect(patient).approveConnection(hospital.address))
        .to.be.revertedWith("No pending connection request");
    });

    it("expires the request after 24 hours", async () => {
      await medchain.connect(hospital).requestConnection(patient.address);
      await increaseTime(DAY + 1);
      await expect(medchain.connect(patient).approveConnection(hospital.address))
        .to.be.revertedWith("No pending connection request");
    });

    it("expires an approval after 24 hours", async () => {
      await medchain.connect(hospital).requestConnection(patient.address);
      await medchain.connect(patient).approveConnection(hospital.address);
      const connection = await medchain.getConnection(patient.address, hospital.address);
      expect(connection.active).to.equal(true);
      expect(connection.pending).to.equal(false);
      await increaseTime(DAY + 1);
      expect(await medchain.isConnectionActive(patient.address, hospital.address)).to.equal(false);
    });

    it("lets the patient reject or revoke", async () => {
      await medchain.connect(hospital).requestConnection(patient.address);
      await medchain.connect(patient).rejectConnection(hospital.address);
      expect((await medchain.getConnection(patient.address, hospital.address)).pending).to.equal(false);

      await medchain.connect(hospital).requestConnection(patient.address);
      await medchain.connect(patient).approveConnection(hospital.address);
      await medchain.connect(patient).revokeConnection(hospital.address);
      expect(await medchain.isConnectionActive(patient.address, hospital.address)).to.equal(false);
      await expect(medchain.connect(patient).revokeConnection(hospital.address))
        .to.be.revertedWith("Hospital connection not active");
    });

    it("lists requesting hospitals once per patient", async () => {
      await medchain.connect(hospital).requestConnection(patient.address);
      await medchain.connect(hospital).requestConnection(patient.address);
      expect(await medchain.getPatientHospitals(patient.address)).to.deep.equal([hospital.address]);
    });
  });

  describe("records and access", () => {
    beforeEach(async () => {
      await medchain.connect(patient).createRecord("cid-root");
      await medchain.connect(doctor).registerProviderPublicKey(ethers.concat(["0x04", ethers.randomBytes(64)]));
    });

    it("grants access only for the patient's own CIDs", async () => {
      await expect(medchain.connect(patient).grantRecordAccess(doctor.address, "cid-unknown", bundle()))
        .to.be.revertedWith("Record not found");
      await medchain.connect(patient).addResult(patient.address, "cid-lab", "laboratory_result");
      expect(await medchain.patientHasRecord(patient.address, "cid-lab")).to.equal(true);
      await medchain.connect(patient).grantRecordAccess(doctor.address, "cid-lab", bundle());
      expect(await medchain.checkRecordAccess(patient.address, doctor.address, "cid-lab")).to.equal(true);
      expect(await medchain.checkRecordAccess(patient.address, doctor.address, "cid-root")).to.equal(false);
    });

    it("caps grant duration at 30 days", async () => {
      await expect(medchain.connect(patient).grantRecordAccess(doctor.address, "cid-root", bundle(31 * DAY)))
        .to.be.revertedWith("Invalid duration");
    });

    it("hides key bundles after revocation", async () => {
      await medchain.connect(patient).grantRecordAccess(doctor.address, "cid-root", bundle());
      await medchain.connect(patient).revokeRecordAccess(doctor.address, "cid-root");
      await expect(medchain.connect(doctor).getKeyBundle(patient.address, "cid-root"))
        .to.be.revertedWith("Access revoked");
    });

    it("caps and enforces provider write access", async () => {
      await expect(medchain.connect(patient).grantWriteAccess(stranger.address, 0))
        .to.be.revertedWith("Invalid duration");
      await expect(medchain.connect(patient).grantWriteAccess(stranger.address, 31 * DAY))
        .to.be.revertedWith("Invalid duration");
      await expect(medchain.connect(stranger).addResult(patient.address, "cid-x", "lab"))
        .to.be.revertedWith("No write access");
      await medchain.connect(patient).grantWriteAccess(stranger.address, DAY);
      await medchain.connect(stranger).addResult(patient.address, "cid-x", "lab");
      await medchain.connect(patient).revokeWriteAccess(stranger.address);
      await expect(medchain.connect(stranger).addResult(patient.address, "cid-y", "lab"))
        .to.be.revertedWith("No write access");
    });

    it("keeps a per-patient audit trail", async () => {
      await medchain.connect(patient).grantRecordAccess(doctor.address, "cid-root", bundle());
      await medchain.connect(doctor).logRecordAccess(patient.address, "cid-root");
      expect(await medchain.getPatientLogCount(patient.address)).to.equal(3n);
      expect(await medchain.getPatientLogCount(stranger.address)).to.equal(0n);
      const last = await medchain.getPatientLog(patient.address, 2);
      expect(last.actor).to.equal(doctor.address);
      expect(last.action).to.equal(4n); // Action.RecordAccessed
    });
  });
});
